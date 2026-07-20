const { param, validationResult } = require('express-validator');

const uuidParam = param('processingId')
  .isUUID('all')
  .withMessage('processingId must be a valid UUID');

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
}

module.exports = { uuidParam, handleValidation };
