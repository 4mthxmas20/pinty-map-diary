const places = require('../services/places');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');

exports.list = catchAsync(async (req, res) => {
  const numbers = (value) => (value ? String(value).split(',').map(Number) : null);
  res.json(await places.list(req.session.userId, req.mapId, {
    bbox: numbers(req.query.bbox),
    near: numbers(req.query.near),
    radius: req.query.radius ? Number(req.query.radius) : null,
    limit: req.query.limit ? Number(req.query.limit) : null,
  }));
});

exports.get = catchAsync(async (req, res) => {
  res.json(await places.getFeature(req.session.userId, req.mapId, req.place.id));
});

exports.create = catchAsync(async (req, res) => {
  res.status(201).json(await places.create(req.session.userId, req.mapId, req.body));
});

exports.update = catchAsync(async (req, res) => {
  res.json(await places.update(req.session.userId, req.place, req.body));
});

// Editors may delete places they created; the owner may delete any
exports.remove = catchAsync(async (req, res) => {
  if (req.mapRole !== 'owner' && req.place.created_by !== req.session.userId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only delete places you added');
  }
  await places.remove(req.place.id);
  res.status(204).end();
});
