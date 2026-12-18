const diaries = require('../services/diaries');
const boards = require('../services/boards');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { toId } = require('../middlewares/loadMapRole');

// ---- Diaries ----

exports.listForPlace = catchAsync(async (req, res) => {
  res.json({ diaries: await diaries.listForPlace(req.session.userId, req.place.id) });
});

exports.create = catchAsync(async (req, res) => {
  res.status(201).json({ diary: await diaries.create(req.session.userId, req.place.id, req.body) });
});

// Loads the diary and its map; a diary the viewer may not read is "not found"
exports.loadDiary = catchAsync(async (req, res, next) => {
  const id = toId(req.params.diaryId);
  const diary = id && await diaries.load(id);
  if (!diary) throw new ApiError(404, 'NOT_FOUND', 'Diary not found');
  req.diary = diary;
  req.mapId = diary.map_id;
  next();
});

exports.get = catchAsync(async (req, res) => {
  const diary = await diaries.get(req.session.userId, req.diary.id);
  if (!diary) throw new ApiError(404, 'NOT_FOUND', 'Diary not found');
  res.json({ diary });
});

exports.update = catchAsync(async (req, res) => {
  if (!(await diaries.get(req.session.userId, req.diary.id))) throw new ApiError(404, 'NOT_FOUND', 'Diary not found');
  res.json({ diary: await diaries.update(req.diary, req.session.userId, req.body) });
});

exports.remove = catchAsync(async (req, res) => {
  if (!(await diaries.get(req.session.userId, req.diary.id)) && req.mapRole !== 'owner') {
    throw new ApiError(404, 'NOT_FOUND', 'Diary not found');
  }
  await diaries.remove(req.diary, req.session.userId, req.mapRole);
  res.status(204).end();
});

// ---- Shared boards ----

const sendBoard = async (res, boardId, status = 200) => res.status(status).json({ board: await boards.state(boardId) });

exports.startBoard = catchAsync(async (req, res) => {
  const id = await boards.start(req.session.userId, req.place, req.body.memberIds || []);
  await sendBoard(res, id, 201);
});

exports.loadBoard = catchAsync(async (req, res, next) => {
  const id = toId(req.params.boardId);
  const board = id && await boards.load(id);
  if (!board) throw new ApiError(404, 'NOT_FOUND', 'Board not found');
  req.board = board;
  req.mapId = board.map_id;
  next();
});

exports.requireBoardMember = catchAsync(async (req, res, next) => {
  if (!(await boards.isMember(req.board.id, req.session.userId))) throw new ApiError(404, 'NOT_FOUND', 'Board not found');
  next();
});

exports.getBoard = catchAsync(async (req, res) => sendBoard(res, req.board.id));
exports.strokes = catchAsync(async (req, res) => {
  res.json({ strokes: await boards.strokes(req.board.id, req.query.after || 0) });
});
exports.mine = catchAsync(async (req, res) => {
  res.json({ boards: await boards.activeFor(req.session.userId) });
});

exports.invite = catchAsync(async (req, res) => {
  await boards.invite(req.board, req.session.userId, req.body.userId);
  await sendBoard(res, req.board.id, 201);
});
exports.leave = catchAsync(async (req, res) => {
  await boards.leave(req.board, req.session.userId, req.params.userId);
  res.status(204).end();
});
exports.addStroke = catchAsync(async (req, res) => {
  res.status(201).json({ id: await boards.addStroke(req.board, req.session.userId, req.body.stroke) });
});
exports.removeStroke = catchAsync(async (req, res) => {
  await boards.removeStroke(req.board, req.session.userId, req.params.strokeId);
  res.status(204).end();
});
exports.closeBoard = catchAsync(async (req, res) => {
  const diaryId = await boards.close(req.board, req.session.userId, req.body);
  res.status(201).json({ diaryId, board: await boards.state(req.board.id) });
});
