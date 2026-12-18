const { body, query } = require('express-validator');
const { idParam } = require('./common');
const { isDrawing, isStroke } = require('../utils/drawing');

const VISIBILITY = ['private', 'friends', 'map'];
const visibility = () => body('visibility').optional().isIn(VISIBILITY).withMessage('visibility is private, friends or map');
const title = () => body('title').optional().isString().trim().isLength({ max: 100 }).withMessage('Title is up to 100 characters');
const text = () => body('body').optional().isString().trim().isLength({ max: 10000 }).withMessage('Diary text is up to 10000 characters');
const drawing = () => body('drawing').optional({ values: 'null' }).custom(isDrawing)
  .withMessage('Drawing is a list of up to 1500 strokes ({ c, w, e?, p })');

exports.diaryIdParam = [idParam('diaryId')];
exports.createDiary = [idParam('placeId'), title(), text(), drawing(), visibility()];
exports.updateDiary = [idParam('diaryId'), title(), text(), drawing(), visibility()];

const userIds = (field) => body(field).isInt({ min: 1, max: 2147483647 }).withMessage('Must be a user id').toInt();
exports.boardIdParam = [idParam('boardId')];
exports.startBoard = [
  idParam('placeId'),
  body('memberIds').optional().isArray({ max: 20 }).withMessage('memberIds is a list of up to 20 user ids'),
  userIds('memberIds.*'),
];
exports.boardStrokes = [idParam('boardId'), query('after').optional().isInt({ min: 0 }).withMessage('after is a stroke id').toInt()];
exports.inviteToBoard = [idParam('boardId'), userIds('userId')];
exports.leaveBoard = [idParam('boardId'), idParam('userId')];
exports.addStroke = [idParam('boardId'), body('stroke').custom(isStroke).withMessage('stroke is { c, w, e?, p } with up to 2000 points')];
exports.removeStroke = [idParam('boardId'), idParam('strokeId')];
exports.closeBoard = [idParam('boardId'), title(), text(), visibility()];
