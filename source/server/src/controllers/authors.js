const authors = require('../services/authors');
const entries = require('../services/entries');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');

const requireAuthor = async (req) => {
  if (!(await entries.isAuthor(req.entry.id, req.session.userId))) {
    throw new ApiError(403, 'NOT_AN_AUTHOR', 'Only co-authors can do this');
  }
};

exports.add = catchAsync(async (req, res) => {
  await requireAuthor(req);
  await authors.add(req.entry, req.session.userId, req.body.userId);
  res.status(201).json({ entry: await entries.get(req.session.userId, req.entry.id) });
});

// The entry's creator may remove other authors; any author may leave
exports.remove = catchAsync(async (req, res) => {
  const isSelf = req.params.userId === req.session.userId;
  if (!isSelf && req.entry.created_by !== req.session.userId) {
    throw new ApiError(403, 'FORBIDDEN', 'Only the entry creator can remove other authors');
  }
  await authors.remove(req.entry.id, req.params.userId);
  res.status(204).end();
});

exports.setMyRating = catchAsync(async (req, res) => {
  await authors.setRating(req.entry.id, req.session.userId, req.body.rating);
  res.json({ entry: await entries.get(req.session.userId, req.entry.id) });
});
