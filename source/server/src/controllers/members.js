const members = require('../services/members');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');

exports.list = catchAsync(async (req, res) => {
  res.json({ members: await members.list(req.mapId) });
});

exports.add = catchAsync(async (req, res) => {
  const member = await members.add(req.mapId, req.session.userId, req.body.userId, req.body.role);
  res.status(201).json({ member });
});

exports.updateRole = catchAsync(async (req, res) => {
  res.json({ member: await members.updateRole(req.mapId, req.params.userId, req.body.role) });
});

// The owner can remove anyone; a member can remove themselves (leave)
exports.remove = catchAsync(async (req, res) => {
  const isSelf = req.params.userId === req.session.userId;
  if (req.mapRole !== 'owner' && !isSelf) {
    throw new ApiError(403, 'FORBIDDEN', 'Only the owner can remove other members');
  }
  await members.remove(req.mapId, req.params.userId);
  res.status(204).end();
});
