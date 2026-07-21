const sharp = require('sharp');
const Tesseract = require('tesseract.js');
const imghash = require('imghash');
const Image = require('../models/Image');
const logger = require('../utils/logger');

const BLUR_THRESHOLD = 100;
const BRIGHTNESS_MIN = 50;
const BRIGHTNESS_MAX = 200;

const INDIAN_STATE_CODES = new Set([
  'AP','AR','AS','BR','CG','GA','GJ','HR','HP','JH','KA','KL',
  'MP','MH','MN','ML','MZ','NL','OD','PB','RJ','SK','TN','TS',
  'TR','UP','UK','WB','AN','CH','DD','DL','JK','LA','LD','PY',
]);

const INDIAN_PLATE_PATTERN = /[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{3,4}/;

const GPS_IN_OCR = /(?:Lat|Latitude|lat)[:\s]*([+-]?\d+\.?\d*)\s*[|,;\s]+\s*(?:Long|Longitude|Lng|long)[:\s]*([+-]?\d+\.?\d*)/i;
const GPS_FALLBACK = /(\d{1,3}\.\d{4,})\s*[|,;\s]+\s*(?:Long|Lng)[:\s]*([+-]?\d{1,3}\.\d{4,})/i;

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

async function reverseGeocode(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'VehicleImageAnalyzer/1.0' },
    });
    const data = await res.json();
    if (data && data.display_name) {
      const parts = data.display_name.split(', ');
      return {
        display: data.display_name,
        short: parts.slice(0, 4).join(', '),
        city: data.address?.city || data.address?.town || data.address?.village || data.address?.county || null,
        state: data.address?.state || null,
        country: data.address?.country || null,
      };
    }
    return null;
  } catch (err) {
    logger.warn('Reverse geocoding failed', { error: err.message });
    return null;
  }
}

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
  const preprocessed = filePath.replace(/(\.\w+)$/, '_preprocessed.png');

  await sharp(filePath)
    .resize({ width: 1200, kernel: 'lanczos3' })
    .greyscale()
    .normalize()
    .sharpen({ sigma: 1 })
    .png()
    .toFile(preprocessed);

  const { data } = await Tesseract.recognize(preprocessed, 'eng', {
    config: { psm: 6 },
  });

  const fs = require('fs');
  fs.unlink(preprocessed, () => {});

  return data.text.trim();
}

function validateVehicleNumber(text) {
  if (!text) {
    return { vehicleNumber: null, valid: false };
  }

  const candidates = [];

  const allCleaned = text.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const globalMatch = allCleaned.match(INDIAN_PLATE_PATTERN);
  if (globalMatch) {
    candidates.push(globalMatch[0]);
  }

  const lines = text.split(/\n/).map((l) => l.replace(/[^A-Za-z0-9 ]/g, '').trim()).filter(Boolean);
  for (const line of lines) {
    const words = line.split(/\s+/);
    for (const word of words) {
      const cleaned = word.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const match = cleaned.match(INDIAN_PLATE_PATTERN);
      if (match) {
        candidates.push(match[0]);
      }
    }
    const lineCleaned = line.replace(/\s+/g, '').toUpperCase();
    const lineMatch = lineCleaned.match(INDIAN_PLATE_PATTERN);
    if (lineMatch) {
      candidates.push(lineMatch[0]);
    }
  }

  for (const candidate of candidates) {
    const stateCode = candidate.substring(0, 2);
    if (INDIAN_STATE_CODES.has(stateCode)) {
      return { vehicleNumber: candidate, valid: true };
    }
  }

  if (candidates.length > 0) {
    return { vehicleNumber: candidates[0], valid: false };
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

function hammingDistance(hash1, hash2) {
  const h1 = BigInt('0x' + hash1);
  const h2 = BigInt('0x' + hash2);
  let xor = h1 ^ h2;
  let count = 0;
  while (xor > 0n) {
    count += Number(xor & 1n);
    xor >>= 1n;
  }
  return count;
}

async function detectDuplicate(filePath, currentProcessingId) {
  try {
    const hash = await imghash.hash(filePath, 16, 'hex');

    const existingImages = await Image.find(
      { phash: { $ne: null }, status: 'completed' },
      'processingId phash originalFilename'
    ).lean();

    let duplicateOf = null;
    let similarity = 0;

    for (const img of existingImages) {
      if (img.processingId === currentProcessingId) continue;
      if (!img.phash) continue;

      const distance = hammingDistance(hash, img.phash);
      const sim = Math.round(((64 - distance) / 64) * 100);

      if (sim > 85 && sim > similarity) {
        similarity = sim;
        duplicateOf = img.processingId;
      }
    }

    return {
      phash: hash,
      isDuplicate: !!duplicateOf,
      duplicateOf,
      similarity,
    };
  } catch (err) {
    logger.error('Duplicate detection failed', { error: err.message });
    return { phash: null, isDuplicate: false, duplicateOf: null, similarity: 0 };
  }
}

function detectTampering(metadata) {
  const signals = [];
  let score = 0;

  if (metadata.software) {
    signals.push(`Editing software detected: ${metadata.software}`);
    score += 40;
  }

  if (!metadata.hasExif) {
    signals.push('EXIF data missing — possible metadata stripping');
    score += 15;
  }

  if (metadata.density && metadata.density !== 72 && metadata.density !== 96) {
    signals.push(`Unusual DPI: ${metadata.density}`);
    score += 10;
  }

  if (metadata.hasAlpha && metadata.format === 'jpeg') {
    signals.push('JPEG with alpha channel (unusual)');
    score += 15;
  }

  if (metadata.orientation && metadata.orientation !== 1) {
    signals.push(`Orientation rotated: ${metadata.orientation}`);
    score += 5;
  }

  return {
    score: Math.min(score, 100),
    isTampered: score >= 30,
    signals,
  };
}

function calculateConfidence(results) {
  let score = 100;
  const deductions = [];

  if (results.blur && !results.blur.pass) {
    score -= 20;
    deductions.push('blurry image (-20)');
  }

  if (results.brightness && (results.brightness.tooDark || results.brightness.tooBright)) {
    score -= 15;
    deductions.push('poor brightness (-15)');
  }

  if (results.dimensions && !results.dimensions.pass) {
    score -= 10;
    deductions.push('low resolution (-10)');
  }

  if (results.screenshot && results.screenshot.isScreenshot) {
    score -= 25;
    deductions.push('screenshot detected (-25)');
  }

  if (results.duplicate && results.duplicate.isDuplicate) {
    score -= 30;
    deductions.push('duplicate image (-30)');
  }

  if (results.tampering && results.tampering.isTampered) {
    score -= 20;
    deductions.push('tampering detected (-20)');
  }

  if (results.vehicleNumber && !results.vehicleNumberValid) {
    score -= 5;
    deductions.push('invalid plate format (-5)');
  }

  return {
    score: Math.max(score, 0),
    deductions,
    quality: score >= 80 ? 'good' : score >= 50 ? 'moderate' : 'poor',
  };
}

async function analyzeImage(filePath, processingId) {
  logger.info('Starting image analysis', { filePath });

  const metadata = await extractMetadata(filePath);

  const [dimResult, blurResult, brightResult, ocrResult, screenshotResult, duplicateResult] = await Promise.allSettled([
    getDimensions(filePath),
    detectBlur(filePath),
    checkBrightness(filePath),
    extractText(filePath),
    detectScreenshot(filePath, metadata),
    detectDuplicate(filePath, processingId),
  ]);

  const dimensions = dimResult.status === 'fulfilled' ? dimResult.value : null;
  const blur = blurResult.status === 'fulfilled' ? blurResult.value : null;
  const brightness = brightResult.status === 'fulfilled' ? brightResult.value : null;
  const ocrText = ocrResult.status === 'fulfilled' ? ocrResult.value : null;
  const screenshot = screenshotResult.status === 'fulfilled' ? screenshotResult.value : null;
  const duplicate = duplicateResult.status === 'fulfilled' ? duplicateResult.value : null;

  [dimResult, blurResult, brightResult, ocrResult, screenshotResult, duplicateResult]
    .filter((r) => r.status === 'rejected')
    .forEach((r, i) => {
      const names = ['dimensions', 'blur', 'brightness', 'ocr', 'screenshot', 'duplicate'];
      logger.error(`${names[i]} check failed`, { error: r.reason.message });
    });

  const { vehicleNumber, valid } = validateVehicleNumber(ocrText);

  let gpsFromOcr = null;
  if (ocrText) {
    let gpsMatch = ocrText.match(GPS_IN_OCR);
    if (!gpsMatch) {
      gpsMatch = ocrText.match(GPS_FALLBACK);
    }
    if (gpsMatch) {
      gpsFromOcr = { lat: parseFloat(gpsMatch[1]), lng: parseFloat(gpsMatch[2]) };
    }
  }

  const finalMetadata = {
    ...metadata,
    gps: metadata.gps || !!gpsFromOcr,
    gpsCoordinates: gpsFromOcr,
    location: null,
  };

  if (gpsFromOcr) {
    finalMetadata.location = await reverseGeocode(gpsFromOcr.lat, gpsFromOcr.lng);
  }

  const tampering = detectTampering(finalMetadata);

  const analysisResults = {
    blur,
    brightness,
    dimensions: dimensions
      ? { ...dimensions, pass: dimensions.width >= 800 && dimensions.height >= 600 }
      : null,
    ocrText,
    vehicleNumber,
    vehicleNumberValid: valid,
    metadata: finalMetadata,
    screenshot,
    duplicate,
    tampering,
  };

  const confidence = calculateConfidence({
    blur,
    brightness,
    dimensions: analysisResults.dimensions,
    screenshot,
    duplicate,
    tampering,
    vehicleNumberValid: valid,
  });

  return {
    ...analysisResults,
    tamperingScore: tampering.score,
    confidence: confidence.score,
    confidenceDetails: confidence,
  };
}

module.exports = { analyzeImage, detectBlur, checkBrightness, extractText, validateVehicleNumber, getDimensions, extractMetadata, detectScreenshot };
