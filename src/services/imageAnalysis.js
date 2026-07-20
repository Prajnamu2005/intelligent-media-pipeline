const sharp = require('sharp');
const Tesseract = require('tesseract.js');
const logger = require('../utils/logger');

const BLUR_THRESHOLD = 100;
const BRIGHTNESS_MIN = 50;
const BRIGHTNESS_MAX = 200;

const INDIAN_PLATE_PATTERN = /[A-Z]{2}[0-9]{1,2}[A-Z]{1,2}[0-9]{3,4}/;

async function getDimensions(filePath) {
  const metadata = await sharp(filePath).metadata();
  return { width: metadata.width, height: metadata.height };
}

async function detectBlur(filePath) {
  const { data } = await sharp(filePath)
    .greyscale()
    .convolve({
      width: 3,
      height: 3,
      kernel: [0, -1, 0, -1, 4, -1, 0, -1, 0],
    })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = new Uint8Array(data);
  const mean = pixels.reduce((s, v) => s + v, 0) / pixels.length;
  const variance = pixels.reduce((s, v) => s + (v - mean) ** 2, 0) / pixels.length;

  return {
    score: Math.round(variance * 100) / 100,
    threshold: BLUR_THRESHOLD,
    pass: variance >= BLUR_THRESHOLD,
  };
}

async function checkBrightness(filePath) {
  const { data } = await sharp(filePath)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = new Uint8Array(data);
  const mean = pixels.reduce((s, v) => s + v, 0) / pixels.length;

  return {
    score: Math.round(mean),
    tooDark: mean < BRIGHTNESS_MIN,
    tooBright: mean > BRIGHTNESS_MAX,
  };
}

async function extractText(filePath) {
  const { data } = await Tesseract.recognize(filePath, 'eng', {
    logger: (info) => {
      if (info.status === 'recognizing text') {
        logger.debug('OCR progress', { progress: info.progress });
      }
    },
  });

  return data.text.trim();
}

function validateVehicleNumber(text) {
  if (!text) {
    return { vehicleNumber: null, valid: false };
  }

  const cleaned = text.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const match = cleaned.match(INDIAN_PLATE_PATTERN);

  if (match) {
    return { vehicleNumber: match[0], valid: true };
  }

  return { vehicleNumber: null, valid: false };
}

async function analyzeImage(filePath) {
  logger.info('Starting image analysis', { filePath });

  const [dimResult, blurResult, brightResult, ocrResult] = await Promise.allSettled([
    getDimensions(filePath),
    detectBlur(filePath),
    checkBrightness(filePath),
    extractText(filePath),
  ]);

  const dimensions = dimResult.status === 'fulfilled' ? dimResult.value : null;
  const blur = blurResult.status === 'fulfilled' ? blurResult.value : null;
  const brightness = brightResult.status === 'fulfilled' ? brightResult.value : null;
  const ocrText = ocrResult.status === 'fulfilled' ? ocrResult.value : null;

  if (dimResult.status === 'rejected') {
    logger.error('Dimensions check failed', { error: dimResult.reason.message });
  }
  if (blurResult.status === 'rejected') {
    logger.error('Blur detection failed', { error: blurResult.reason.message });
  }
  if (brightResult.status === 'rejected') {
    logger.error('Brightness check failed', { error: brightResult.reason.message });
  }
  if (ocrResult.status === 'rejected') {
    logger.error('OCR extraction failed', { error: ocrResult.reason.message });
  }

  const { vehicleNumber, valid } = validateVehicleNumber(ocrText);

  return {
    blur,
    brightness,
    dimensions: dimensions
      ? { ...dimensions, pass: dimensions.width >= 800 && dimensions.height >= 600 }
      : null,
    ocrText,
    vehicleNumber,
    vehicleNumberValid: valid,
    tamperingScore: null,
    confidence: null,
  };
}

module.exports = { analyzeImage, detectBlur, checkBrightness, extractText, validateVehicleNumber, getDimensions };
