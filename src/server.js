const app = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const connectDatabase = require('./config/db');
const { createImageWorker } = require('./workers/imageWorker');

async function checkRedis() {
  const Redis = require('ioredis');
  const client = new Redis(config.redisUrl, {
    lazyConnect: true,
    retryStrategy: () => null,
    connectTimeout: 5000,
    tls: {},
  });

  try {
    await client.connect();
    await client.ping();
    await client.quit();
    return true;
  } catch {
    return false;
  }
}

async function start() {
  await connectDatabase();

  const redisAvailable = await checkRedis();

  let worker;
  if (redisAvailable) {
    worker = createImageWorker();
  } else {
    logger.warn(
      'Redis is not available. Uploads will still be accepted, but image processing will be disabled until Redis is started.'
    );
  }

  app.listen(config.port, () => {
    logger.info(`Server listening on port ${config.port}`);
  });

  const shutdown = async () => {
    logger.info('Shutting down');
    if (worker) await worker.close();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((error) => {
  logger.error('Failed to start server', { error: error.message });
  process.exit(1);
});
