const sharp = require('sharp');
const Tesseract = require('tesseract.js');
const logger = require('../utils/logger');

const BLUR_THRESHOLD = 100;
const BRIGHTNESS_MIN = 50;
const BRIGHTNESS_MAX = 200;

const INDIAN_PLATE_PATTERN = /[A-Z]{2}[0-9]{1,2}[A-Z]{1,2}[0-9]{3,4}/;

const COMMON_SCREENSHOT_DIMS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1536, height: 864 },
  { width: 2560, height: 1440 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
];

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

async function extractMetadata(filePath) {
  const meta = await sharp(filePath).metadata();

  const hasExif = !!(meta.exif && meta.exif.length > 0);

  let camera = null;
  let software = null;
  let gps = false;
  let orientation = meta.orientation || null;

  if (hasExif) {
    const exifStr = meta.exif.toString('latin1');
    if (/Make|Canon|Nikon|Sony|Samsung|Apple|Xiaomi|OnePlus|Huawei/i.test(exifStr)) {
      const makeMatch = exifStr.match(/(Canon|Nikon|Sony|Samsung|Apple|Xiaomi|OnePlus|Huawei)/i);
      if (makeMatch) camera = makeMatch[1];
    }
    if (/Photoshop|GIMP|Snapseed|Lightroom|VSCO/i.test(exifStr)) {
      const swMatch = exifStr.match(/(Photoshop|GIMP|Snapseed|Lightroom|VSCO)/i);
      if (swMatch) software = swMatch[1];
    }
    if (/GPS/i.test(exifStr)) {
      gps = true;
    }
  }

  return {
    format: meta.format || null,
    hasExif,
    camera,
    software,
    gps,
    orientation,
    density: meta.density || null,
    hasAlpha: meta.hasAlpha || false,
  };
}

async function detectScreenshot(filePath, metadata) {
  const meta = await sharp(filePath).metadata();
  const { width, height } = meta;

  const isCommonScreenshotSize = COMMON_SCREENSHOT_DIMS.some(
    (d) => d.width === width && d.height === height
  );

  const aspectRatio = width / height;
  const isDesktopRatio =
    Math.abs(aspectRatio - 16 / 9) < 0.05 ||
    Math.abs(aspectRatio - 16 / 10) < 0.05 ||
    Math.abs(aspectRatio - 4 / 3) < 0.05;

  let hasEditingSoftware = false;
  if (metadata && metadata.software) {
    hasEditingSoftware = true;
  }

  const score =
    (isCommonScreenshotSize ? 30 : 0) +
    (isDesktopRatio ? 20 : 0) +
    (hasEditingSoftware ? 30 : 0) +
    (!metadata?.gps && metadata?.hasExif ? 10 : 0) +
    (!metadata?.hasExif ? 10 : 0);

  const isScreenshot = score >= 40;

  return {
    score,
    isScreenshot,
    reasons: {
      commonDimensions: isCommonScreenshotSize,
      desktopAspectRatio: isDesktopRatio,
      editingSoftwareDetected: hasEditingSoftware,
      noGpsData: !metadata?.gps,
      noExifData: !metadata?.hasExif,
    },
  };
}

async function analyzeImage(filePath) {
  logger.info('Starting image analysis', { filePath });

  const metadata = await extractMetadata(filePath);

  const [dimResult, blurResult, brightResult, ocrResult, screenshotResult] = await Promise.allSettled([
    getDimensions(filePath),
    detectBlur(filePath),
    checkBrightness(filePath),
    extractText(filePath),
    detectScreenshot(filePath, metadata),
  ]);

  const dimensions = dimResult.status === 'fulfilled' ? dimResult.value : null;
  const blur = blurResult.status === 'fulfilled' ? blurResult.value : null;
  const brightness = brightResult.status === 'fulfilled' ? brightResult.value : null;
  const ocrText = ocrResult.status === 'fulfilled' ? ocrResult.value : null;
  const screenshot = screenshotResult.status === 'fulfilled' ? screenshotResult.value : null;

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
  if (screenshotResult.status === 'rejected') {
    logger.error('Screenshot detection failed', { error: screenshotResult.reason.message });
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
    metadata,
    screenshot,
    tamperingScore: null,
    confidence: null,
  };
}

module.exports = { analyzeImage, detectBlur, checkBrightness, extractText, validateVehicleNumber, getDimensions, extractMetadata, detectScreenshot };
