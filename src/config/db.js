const mongoose = require('mongoose');
const config = require('./index');
const logger = require('../utils/logger');

async function connectDatabase() {
  try {
    await mongoose.connect(config.mongoUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
    logger.info('Connected to MongoDB');
  } catch (error) {
    logger.error(
      'MongoDB connection failed. Make sure MongoDB is running on the configured URI.',
      { uri: config.mongoUri, error: error.message }
    );
    process.exit(1);
  }
}

module.exports = connectDatabase;
