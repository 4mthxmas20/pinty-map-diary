const ApiError = require('../utils/ApiError');

module.exports = function requireAuth(req, res, next) {
  if (!req.session.userId) return next(new ApiError(401, 'UNAUTHENTICATED', 'Please log in'));
  next();
};
