const maps = require('../services/maps');
const catchAsync = require('../utils/catchAsync');

exports.list = catchAsync(async (req, res) => {
  res.json({ maps: await maps.listForUser(req.session.userId) });
});

exports.create = catchAsync(async (req, res) => {
  const map = await maps.create(req.session.userId, req.body);
  res.status(201).json({ map });
});

exports.get = catchAsync(async (req, res) => {
  res.json({ map: await maps.get(req.session.userId, req.mapId) });
});

exports.update = catchAsync(async (req, res) => {
  res.json({ map: await maps.update(req.session.userId, req.mapId, req.body) });
});

exports.remove = catchAsync(async (req, res) => {
  await maps.remove(req.mapId);
  res.status(204).end();
});
