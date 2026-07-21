const { Queue } = require('bullmq');
const config = require('../config');
const logger = require('../utils/logger');

let _queue = null;

function getQueue() {
  if (!_queue) {
    _queue = new Queue('image-processing', {
      connection: { url: config.redisUrl, tls: {} },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
      },
    });
  }
  return _queue;
}

async function enqueueImageJob(processingId) {
  const queue = getQueue();
  const job = await queue.add('process-image', { processingId });
  logger.info('Enqueued image job', { processingId, jobId: job.id });
  return job;
}

module.exports = { enqueueImageJob };
