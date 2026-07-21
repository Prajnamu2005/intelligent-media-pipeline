const mongoose = require('mongoose');

const analysisSchema = new mongoose.Schema({
  blur: {
    score: { type: Number, default: null },
    threshold: { type: Number, default: null },
    pass: { type: Boolean, default: null },
  },
  brightness: {
    score: { type: Number, default: null },
    tooDark: { type: Boolean, default: null },
    tooBright: { type: Boolean, default: null },
  },
  dimensions: {
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    pass: { type: Boolean, default: null },
  },
  ocrText: { type: String, default: null },
  vehicleNumber: { type: String, default: null },
  vehicleNumberValid: { type: Boolean, default: null },
  metadata: {
    format: { type: String, default: null },
    hasExif: { type: Boolean, default: null },
    camera: { type: String, default: null },
    software: { type: String, default: null },
    gps: { type: Boolean, default: null },
    gpsCoordinates: { type: mongoose.Schema.Types.Mixed, default: null },
    orientation: { type: Number, default: null },
    density: { type: Number, default: null },
    hasAlpha: { type: Boolean, default: null },
  },
  screenshot: {
    score: { type: Number, default: null },
    isScreenshot: { type: Boolean, default: null },
    reasons: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  duplicate: {
    isDuplicate: { type: Boolean, default: null },
    duplicateOf: { type: String, default: null },
    similarity: { type: Number, default: null },
  },
  tampering: {
    score: { type: Number, default: null },
    isTampered: { type: Boolean, default: null },
    signals: { type: [String], default: [] },
  },
  tamperingScore: { type: Number, default: null },
  confidence: { type: Number, default: null },
  confidenceDetails: {
    deductions: { type: [String], default: [] },
    quality: { type: String, default: null },
  },
}, { _id: false });

const imageSchema = new mongoose.Schema({
  processingId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  originalFilename: { type: String, required: true },
  storedFilename: { type: String, required: true },
  path: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true },
  status: {
    type: String,
    enum: ['pending', 'processing', 'completed', 'failed'],
    default: 'pending',
  },
  phash: { type: String, default: null },
  analysis: { type: analysisSchema, default: () => ({}) },
  failureReason: { type: String, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Image', imageSchema);
