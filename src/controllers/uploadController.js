const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const Image = require('../models/Image');
const { analyzeImage } = require('../services/imageAnalysis');
const logger = require('../utils/logger');

async function uploadImage(req, res, next) {
  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'No image file provided' });
    }

    const processingId = uuidv4();

    const image = await Image.create({
      processingId,
      originalFilename: file.originalname,
      storedFilename: file.filename,
      path: file.path,
      mimeType: file.mimetype,
      size: file.size,
      status: 'processing',
    });

    logger.info('Image uploaded, processing inline', { processingId, filename: file.originalname });

    analyzeImage(file.path, processingId)
      .then(async (analysis) => {
        image.status = 'completed';
        image.analysis = analysis;
        if (analysis.duplicate?.phash) {
          image.phash = analysis.duplicate.phash;
        }
        await image.save();
        logger.info('Image analysis completed', { processingId });
      })
      .catch(async (err) => {
        logger.error('Image analysis failed', { processingId, error: err.message });
        await Image.findOneAndUpdate(
          { processingId },
          { status: 'failed', failureReason: err.message }
        );
      })
      .finally(() => {
        fs.unlink(file.path, () => {});
      });

    res.status(202).json({ processingId, status: 'processing' });
  } catch (error) {
    next(error);
  }
}

module.exports = { uploadImage };
