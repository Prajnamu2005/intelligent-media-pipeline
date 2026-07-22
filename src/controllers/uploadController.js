const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const Image = require('../models/Image');
const { enqueueImageJob } = require('../services/queueService');
const { analyzeImage } = require('../services/imageAnalysis');
const logger = require('../utils/logger');

async function processInline(file, processingId) {
  try {
    const analysis = await analyzeImage(file.path, processingId);
    await Image.findOneAndUpdate(
      { processingId },
      {
        status: 'completed',
        analysis,
        ...(analysis.duplicate?.phash ? { phash: analysis.duplicate.phash } : {}),
      }
    );
    logger.info('Inline analysis completed', { processingId });
  } catch (err) {
    logger.error('Inline analysis failed', { processingId, error: err.message });
    await Image.findOneAndUpdate(
      { processingId },
      { status: 'failed', failureReason: err.message }
    );
  } finally {
    fs.unlink(file.path, () => {});
  }
}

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
      status: 'pending',
    });

    let queued = false;
    try {
      await enqueueImageJob(processingId);
      queued = true;
      logger.info('Job enqueued to queue', { processingId });
    } catch (queueError) {
      logger.warn('Queue unavailable, falling back to inline processing', {
        processingId,
        error: queueError.message,
      });
    }

    if (queued) {
      image.status = 'pending';
      await image.save();
    } else {
      image.status = 'processing';
      await image.save();
      processInline(file, processingId);
    }

    logger.info('Image uploaded', { processingId, filename: file.originalname });
    res.status(202).json({ processingId, status: image.status });
  } catch (error) {
    next(error);
  }
}

module.exports = { uploadImage };
