const { validationResult } = require('express-validator');
const ApiError = require('../utils/ApiError');

// Run after an express-validator chain; turns failures into a 400 with per-field details
module.exports = function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const details = result.array({ onlyFirstError: true }).map((e) => ({ field: e.path, message: e.msg }));
  next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid input', details));
};
