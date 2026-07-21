const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const { handleSingleUpload } = require('../middleware/upload');
const { validateImage } = require('../middleware/validateImage');
const { uploadImage } = require('../controllers/uploadController');

const router = Router();

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many uploads. Please try again in a minute.' },
});

router.post('/upload', uploadLimiter, handleSingleUpload('image'), validateImage, uploadImage);

module.exports = router;
