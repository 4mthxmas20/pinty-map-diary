const entries = require('../services/entries');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');

const etagFor = (entry) => `"v${entry.version}"`;

// Accepts only our own strong ETags, e.g. "v3" (Node already trims header values)
function parseIfMatch(header) {
  const match = /^"v(\d{1,9})"$/.exec(header);
  return match ? Number(match[1]) : null;
}

// ?limit (1-100, default 20) and ?cursor (nextCursor from the previous page)
exports.listForPlace = catchAsync(async (req, res) => {
  const limit = req.query.limit ? Number(req.query.limit) : entries.PAGE_SIZE;
  const cursor = req.query.cursor ? entries.decodeCursor(req.query.cursor) : null;
  res.json(await entries.listForPlace(req.session.userId, req.place.id, { limit, cursor }));
});

exports.create = catchAsync(async (req, res) => {
  const entry = await entries.create(req.session.userId, req.place.id, req.body);
  res.status(201).set('ETag', etagFor(entry)).json({ entry });
});

exports.get = catchAsync(async (req, res) => {
  const entry = await entries.get(req.session.userId, req.entry.id);
  res.set('ETag', etagFor(entry)).json({ entry });
});

exports.update = catchAsync(async (req, res) => {
  if (!(await entries.isAuthor(req.entry.id, req.session.userId))) {
    throw new ApiError(403, 'NOT_AN_AUTHOR', 'Only co-authors can edit this entry');
  }
  const header = req.get('If-Match');
  if (!header) throw new ApiError(428, 'PRECONDITION_REQUIRED', 'Send the If-Match header with the version you edited');
  const version = parseIfMatch(header);
  // An unrecognised tag can never match the current version
  const entry = await entries.update(req.session.userId, req.entry.id, version ?? -1, req.body);
  res.set('ETag', etagFor(entry)).json({ entry });
});

// Editors may delete entries they created; the owner may delete any
exports.remove = catchAsync(async (req, res) => {
  if (req.mapRole !== 'owner' && req.entry.created_by !== req.session.userId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only delete entries you created');
  }
  await entries.remove(req.entry.id);
  res.status(204).end();
});
