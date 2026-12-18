const { body } = require('express-validator');
const { idParam } = require('./common');

const userId = (field) => body(field).isInt({ min: 1, max: 2147483647 }).withMessage('Must be a user id').toInt();
const rating = (field) => body(field).custom((value) => value === null || (Number.isInteger(value) && value >= 1 && value <= 5))
  .withMessage('Rating is 1-5, or null to clear');

exports.sessionIdParam = [idParam('sessionId')];

exports.start = [
  idParam('placeId'),
  body('memberIds').optional().isArray({ max: 20 }).withMessage('memberIds is a list of up to 20 user ids'),
  userId('memberIds.*'),
];

exports.invite = [idParam('sessionId'), userId('userId')];
exports.removeMember = [idParam('sessionId'), idParam('userId')];

exports.addDish = [
  idParam('sessionId'),
  body('name').isString().trim().isLength({ min: 1, max: 80 }).withMessage('Dish name is 1-80 characters'),
];
exports.dishIdParams = [idParam('sessionId'), idParam('dishId')];
exports.rateDish = [
  idParam('sessionId'), idParam('dishId'),
  rating('rating'),
  body('note').optional().isString().trim().isLength({ max: 200 }).withMessage('Note is up to 200 characters'),
];

exports.rateOverall = [idParam('sessionId'), rating('rating')];
exports.close = [
  idParam('sessionId'),
  body('title').optional().isString().trim().isLength({ min: 1, max: 100 }).withMessage('Title is 1-100 characters'),
];
