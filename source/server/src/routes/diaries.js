const express = require('express');
const controller = require('../controllers/diaries');
const rules = require('../validations/diaries');
const validate = require('../middlewares/validate');
const requireAuth = require('../middlewares/requireAuth');
const { requireMapRole } = require('../middlewares/loadMapRole');

// Mounted at /api/diaries
const diaries = express.Router();
diaries.use(requireAuth);
diaries.get('/:diaryId', rules.diaryIdParam, validate, controller.loadDiary, requireMapRole('viewer'), controller.get);
diaries.patch('/:diaryId', rules.updateDiary, validate, controller.loadDiary, requireMapRole('viewer'), controller.update);
diaries.delete('/:diaryId', rules.diaryIdParam, validate, controller.loadDiary, requireMapRole('viewer'), controller.remove);

// Mounted at /api/boards. The board's map must still be visible, and the caller on the board.
const boards = express.Router();
boards.use(requireAuth);
const member = [controller.loadBoard, requireMapRole('viewer'), controller.requireBoardMember];
boards.get('/:boardId', rules.boardIdParam, validate, ...member, controller.getBoard);
boards.get('/:boardId/strokes', rules.boardStrokes, validate, ...member, controller.strokes);
boards.post('/:boardId/members', rules.inviteToBoard, validate, ...member, controller.invite);
boards.delete('/:boardId/members/:userId', rules.leaveBoard, validate, ...member, controller.leave);
boards.post('/:boardId/strokes', rules.addStroke, validate, ...member, controller.addStroke);
boards.delete('/:boardId/strokes/:strokeId', rules.removeStroke, validate, ...member, controller.removeStroke);
boards.post('/:boardId/close', rules.closeBoard, validate, ...member, controller.closeBoard);

module.exports = { diaries, boards };
