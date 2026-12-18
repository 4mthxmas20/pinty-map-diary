const ApiError = require('../utils/ApiError');

// CSRF defence alongside sameSite cookies: every write must declare a JSON body.
// A plain cross-site HTML form cannot send this content type.
module.exports = function requireJson(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  // Checked on the header itself: req.is() ignores requests without a body, such as DELETE
  if (!/^application\/json\s*(;|$)/i.test(req.get('Content-Type') || '')) {
    return next(new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Requests must use Content-Type: application/json'));
  }
  next();
};
