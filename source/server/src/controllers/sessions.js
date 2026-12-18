const sessions = require('../services/sessions');
const boards = require('../services/boards');
const realtime = require('../services/realtime');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { toId } = require('../middlewares/loadMapRole');

const send = async (res, sessionId, status = 200) => res.status(status).json({ session: await sessions.state(sessionId) });

// Loads the session and the map it belongs to, for the shared requireMapRole check
exports.load = catchAsync(async (req, res, next) => {
  const id = toId(req.params.sessionId);
  const session = id && await sessions.load(id);
  if (!session) throw new ApiError(404, 'NOT_FOUND', 'Dining session not found');
  req.dining = session;
  req.mapId = session.map_id;
  next();
});

// Non-members get 404, so a session's existence is not revealed
exports.requireMember = catchAsync(async (req, res, next) => {
  if (!(await sessions.isMember(req.dining.id, req.session.userId))) {
    throw new ApiError(404, 'NOT_FOUND', 'Dining session not found');
  }
  next();
});

exports.invitable = catchAsync(async (req, res) => {
  res.json({ friends: await sessions.invitableFriends(req.session.userId, req.place.map_id) });
});

exports.start = catchAsync(async (req, res) => {
  const id = await sessions.start(req.session.userId, req.place, req.body.memberIds || []);
  await send(res, id, 201);
});

exports.get = catchAsync(async (req, res) => send(res, req.dining.id));

exports.mine = catchAsync(async (req, res) => {
  res.json({ sessions: await sessions.activeFor(req.session.userId) });
});

// A token for the user's own channel and, optionally, one session or board
// they are in. Board members may also publish (live pen strokes).
exports.realtimeToken = catchAsync(async (req, res) => {
  if (!realtime.isEnabled()) return res.json({ enabled: false });
  const userId = req.session.userId;
  const channels = [realtime.userChannel(userId)];
  const publish = [];
  if (req.query.sessionId !== undefined) {
    const sessionId = toId(req.query.sessionId);
    if (!sessionId || !(await sessions.isMember(sessionId, userId))) {
      throw new ApiError(404, 'NOT_FOUND', 'Dining session not found');
    }
    channels.push(realtime.sessionChannel(sessionId));
  }
  if (req.query.boardId !== undefined) {
    const boardId = toId(req.query.boardId);
    if (!boardId || !(await boards.isMember(boardId, userId))) throw new ApiError(404, 'NOT_FOUND', 'Board not found');
    channels.push(boards.channel(boardId));
    publish.push(boards.channel(boardId));
  }
  // A broken key or an Ably outage must not break sessions and boards: browsers fall back to polling
  try {
    res.json({ enabled: true, ...(await realtime.subscribeToken(userId, channels, publish)) });
  } catch (err) {
    console.warn('Realtime unavailable, clients will poll:', err.message);
    res.json({ enabled: false });
  }
});

exports.invite = catchAsync(async (req, res) => {
  await sessions.invite(req.dining, req.session.userId, req.body.userId);
  await send(res, req.dining.id, 201);
});

exports.removeMember = catchAsync(async (req, res) => {
  await sessions.removeMember(req.dining, req.session.userId, req.params.userId);
  res.status(204).end();
});

exports.addDish = catchAsync(async (req, res) => {
  await sessions.addDish(req.dining, req.session.userId, req.body.name);
  await send(res, req.dining.id, 201);
});

exports.removeDish = catchAsync(async (req, res) => {
  await sessions.removeDish(req.dining, req.session.userId, req.params.dishId);
  await send(res, req.dining.id);
});

exports.rateDish = catchAsync(async (req, res) => {
  await sessions.rateDish(req.dining, req.session.userId, req.params.dishId, req.body.rating, req.body.note ?? '');
  await send(res, req.dining.id);
});

exports.finish = catchAsync(async (req, res) => {
  await sessions.finish(req.dining, req.session.userId);
  await send(res, req.dining.id);
});

exports.rateOverall = catchAsync(async (req, res) => {
  await sessions.rateOverall(req.dining, req.session.userId, req.body.rating);
  await send(res, req.dining.id);
});

exports.close = catchAsync(async (req, res) => {
  const entryId = await sessions.close(req.dining, req.session.userId, req.body);
  res.status(201).json({ entryId, session: await sessions.state(req.dining.id) });
});
