const { Router } = require('express');
const { handleSingleUpload } = require('../middleware/upload');
const { validateImage } = require('../middleware/validateImage');
const { uploadImage } = require('../controllers/uploadController');

const router = Router();

router.post('/upload', handleSingleUpload('image'), validateImage, uploadImage);

module.exports = router;
