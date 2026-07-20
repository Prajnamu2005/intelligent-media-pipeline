const { Router } = require('express');
const { handleSingleUpload } = require('../middleware/upload');
const { uploadImage } = require('../controllers/uploadController');

const router = Router();

router.post('/upload', handleSingleUpload('image'), uploadImage);

module.exports = router;
