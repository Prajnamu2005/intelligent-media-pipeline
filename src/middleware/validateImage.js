const sharp = require('sharp');
const fs = require('fs');
const logger = require('../utils/logger');

async function validateImage(req, res, next) {
  if (!req.file) return next();

  try {
    await sharp(req.file.path).metadata();
    next();
  } catch (err) {
    fs.unlink(req.file.path, () => {});
    logger.warn('Rejected invalid image file', {
      originalname: req.file.originalname,
      error: err.message,
    });
    res.status(400).json({ error: 'File is not a valid image' });
  }
}

module.exports = { validateImage };
