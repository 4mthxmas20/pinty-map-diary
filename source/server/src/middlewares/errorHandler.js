const ApiError = require('../utils/ApiError');
const env = require('../config/env');

const PG_ERRORS = {
  23505: [409, 'CONFLICT', 'That already exists'],
  23503: [400, 'BAD_REFERENCE', 'A referenced record does not exist'],
  23514: [400, 'CONSTRAINT_VIOLATION', 'A value is out of range'],
  '22P02': [400, 'BAD_INPUT', 'Malformed input'],
};

// eslint-disable-next-line no-unused-vars
module.exports = function errorHandler(err, req, res, next) {
  if (err instanceof ApiError) {
    const body = { error: { code: err.code, message: err.message } };
    if (err.details) body.error.details = err.details;
    if (err.extra) Object.assign(body, err.extra);
    return res.status(err.status).json(body);
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON body' } });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } });
  }
  if (err.code && PG_ERRORS[err.code]) {
    const [status, code, message] = PG_ERRORS[err.code];
    return res.status(status).json({ error: { code, message } });
  }
  if (!env.isTest) console.error(err);
  const message = env.isProduction ? 'Something went wrong' : err.message;
  res.status(500).json({ error: { code: 'INTERNAL', message } });
};
