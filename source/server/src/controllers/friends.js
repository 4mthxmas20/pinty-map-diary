const friends = require('../services/friends');
const catchAsync = require('../utils/catchAsync');

exports.list = catchAsync(async (req, res) => {
  res.json(await friends.list(req.session.userId));
});

exports.sendRequest = catchAsync(async (req, res) => {
  const user = await friends.sendRequest(req.session.userId, req.body.username);
  res.status(201).json({ user });
});

exports.accept = catchAsync(async (req, res) => {
  await friends.accept(req.session.userId, req.params.userId);
  res.json(await friends.list(req.session.userId));
});

exports.removeRequest = catchAsync(async (req, res) => {
  await friends.removeRequest(req.session.userId, req.params.userId);
  res.status(204).end();
});

exports.unfriend = catchAsync(async (req, res) => {
  await friends.unfriend(req.session.userId, req.params.userId);
  res.status(204).end();
});
