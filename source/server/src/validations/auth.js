const { body } = require('express-validator');

exports.register = [
  body('username').isString().trim().matches(/^[A-Za-z0-9_]{3,20}$/)
    .withMessage('Username is 3-20 letters, digits or underscores'),
  body('email').isString().trim().isEmail().withMessage('Enter a valid email address')
    .isLength({ max: 254 }).normalizeEmail({ gmail_remove_dots: false }),
  body('password').isString().isLength({ min: 8, max: 72 }).withMessage('Password is 8-72 characters')
    .matches(/[A-Za-z]/).withMessage('Password needs at least one letter')
    .matches(/\d/).withMessage('Password needs at least one digit'),
  body('displayName').isString().trim().isLength({ min: 1, max: 40 }).withMessage('Display name is 1-40 characters'),
];

exports.login = [
  body('username').isString().trim().notEmpty().withMessage('Username is required'),
  body('password').isString().notEmpty().withMessage('Password is required'),
];

exports.preferences = [
  body('shareRatings').optional().isBoolean({ strict: true }).withMessage('shareRatings is true or false'),
  body('ratingScope').optional().isIn(['friends', 'everyone']).withMessage('ratingScope is friends or everyone'),
  body().custom((value = {}) => {
    if (value.shareRatings === undefined && value.ratingScope === undefined) throw new Error('Nothing to update');
    return true;
  }),
];

exports.googleComplete = [
  body('username').isString().trim().matches(/^[A-Za-z0-9_]{3,20}$/)
    .withMessage('Username is 3-20 letters, digits or underscores'),
  body('displayName').isString().trim().isLength({ min: 1, max: 40 }).withMessage('Display name is 1-40 characters'),
];
