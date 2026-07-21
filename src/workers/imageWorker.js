const { Worker } = require('bullmq');
const Image = require('../models/Image');
const { analyzeImage } = require('../services/imageAnalysis');
const config = require('../config');
const logger = require('../utils/logger');

async function processJob(job) {
  const { processingId } = job.data;
  const startTime = Date.now();

  logger.info('Worker started', { processingId, jobId: job.id });

  const image = await Image.findOne({ processingId });
  if (!image) {
    throw new Error(`Image record not found: ${processingId}`);
  }

  image.status = 'processing';
  await image.save();

  const analysis = await analyzeImage(image.path, image.processingId);

  image.status = 'completed';
  image.analysis = analysis;
  if (analysis.duplicate?.phash) {
    image.phash = analysis.duplicate.phash;
  }
  await image.save();

  const duration = Date.now() - startTime;
  logger.info('Worker completed', { processingId, durationMs: duration });
}

function createImageWorker() {
  const worker = new Worker('image-processing', processJob, {
    connection: { url: config.redisUrl, tls: {} },
  });

  worker.on('failed', async (job, error) => {
    logger.error('Worker job failed', {
      processingId: job?.data?.processingId,
      error: error.message,
    });

    try {
      await Image.findOneAndUpdate(
        { processingId: job.data.processingId },
        { status: 'failed', failureReason: error.message }
      );
    } catch (dbError) {
      logger.error('Failed to persist worker failure to DB', {
        processingId: job.data.processingId,
        error: dbError.message,
      });
    }
  });

  let redisLogged = false;
  worker.on('error', (error) => {
    if (error.code === 'ECONNREFUSED' && !redisLogged) {
      redisLogged = true;
      logger.warn(
        'Worker cannot connect to Redis. Uploads will be accepted but processing will not start until Redis is available.',
        { address: `${error.address}:${error.port}` }
      );
    }
  });

  logger.info('Image processing worker created');
  return worker;
}

module.exports = { createImageWorker };
