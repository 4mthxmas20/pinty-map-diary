const { body, query } = require('express-validator');
const { decodeCursor } = require('../services/entries');
const { idParam, notInFuture } = require('./common');

const rating = () => body('rating').optional({ values: 'null' })
  .isInt({ min: 1, max: 5 }).withMessage('Rating is 1 to 5').toInt();

const textFields = (optional) => {
  const field = (name) => (optional ? body(name).optional() : body(name));
  return [
    field('visitDate').isISO8601({ strict: true }).withMessage('Enter a valid date')
      .isLength({ min: 10, max: 10 }).withMessage('Use the YYYY-MM-DD format').custom(notInFuture),
    field('title').isString().trim().isLength({ min: 1, max: 100 }).withMessage('Title is 1-100 characters'),
    field('body').isString().trim().isLength({ min: 1, max: 5000 }).withMessage('Text is 1-5000 characters'),
  ];
};

exports.createEntry = [idParam('placeId'), ...textFields(false), rating()];

exports.updateEntry = [
  idParam('entryId'),
  ...textFields(true),
  body().custom((value = {}) => {
    if (!['visitDate', 'title', 'body'].some((k) => value[k] !== undefined)) {
      throw new Error('Change at least one of visitDate, title or body');
    }
    return true;
  }),
];

exports.entryIdParam = [idParam('entryId')];

exports.addAuthor = [
  idParam('entryId'),
  body('userId').isInt({ min: 1, max: 2147483647 }).withMessage('userId must be a positive integer').toInt(),
];

exports.authorParams = [idParam('entryId'), idParam('userId')];

exports.setRating = [
  idParam('entryId'),
  body('rating').custom((value) => {
    if (value === null || (Number.isInteger(value) && value >= 1 && value <= 5)) return true;
    throw new Error('Rating is 1 to 5, or null to clear it');
  }),
];

// One page of a place's entries
exports.listEntries = [
  idParam('placeId'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit is 1-100'),
  query('cursor').optional().isString().isLength({ max: 64 }).bail()
    .custom((value) => {
      if (!decodeCursor(value)) throw new Error('cursor is not one this API gave out');
      return true;
    }),
];
