// Forward rejected promises from async handlers to the error handler
const catchAsync = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = catchAsync;
