const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const Image = require('../models/Image');
const { enqueueImageJob } = require('../services/queueService');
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
      status: 'pending',
    });

    try {
      await enqueueImageJob(processingId);
    } catch (queueError) {
      await Image.deleteOne({ processingId });
      fs.unlink(file.path, () => {});
      logger.error('Failed to enqueue job, rolled back image and file', {
        processingId,
        error: queueError.message,
      });
      return res.status(503).json({ error: 'Processing queue unavailable' });
    }

    logger.info('Image uploaded', { processingId, filename: file.originalname });

    res.status(201).json({ processingId, status: image.status });
  } catch (error) {
    next(error);
  }
}

module.exports = { uploadImage };
