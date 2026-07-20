const Image = require('../models/Image');

const PUBLIC_PROJECTION = {
  _id: 0, __v: 0, path: 0, storedFilename: 0, failureReason: 0,
};

async function getStatus(req, res, next) {
  try {
    const image = await Image.findOne(
      { processingId: req.params.processingId },
      'processingId status'
    );

    if (!image) {
      return res.status(404).json({ error: 'Image not found' });
    }

    res.json({ processingId: image.processingId, status: image.status });
  } catch (error) {
    next(error);
  }
}

async function getResults(req, res, next) {
  try {
    const image = await Image.findOne(
      { processingId: req.params.processingId },
      PUBLIC_PROJECTION
    );

    if (!image) {
      return res.status(404).json({ error: 'Image not found' });
    }

    if (image.status === 'pending' || image.status === 'processing') {
      return res.status(400).json({ error: `Image is still ${image.status}` });
    }

    res.json(image);
  } catch (error) {
    next(error);
  }
}

async function getErrors(req, res, next) {
  try {
    const image = await Image.findOne(
      { processingId: req.params.processingId },
      'processingId status failureReason'
    );

    if (!image) {
      return res.status(404).json({ error: 'Image not found' });
    }

    if (image.status !== 'failed') {
      return res.status(400).json({ error: 'Image has not failed', status: image.status });
    }

    res.json({
      processingId: image.processingId,
      status: image.status,
      failureReason: image.failureReason,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { getStatus, getResults, getErrors };
