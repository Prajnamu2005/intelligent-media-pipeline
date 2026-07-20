const { Router } = require('express');
const { uuidParam, handleValidation } = require('../utils/validators');
const { getStatus, getResults, getErrors } = require('../controllers/statusController');

const router = Router();

router.get('/status/:processingId', uuidParam, handleValidation, getStatus);
router.get('/results/:processingId', uuidParam, handleValidation, getResults);
router.get('/results/:processingId/errors', uuidParam, handleValidation, getErrors);

module.exports = router;
