const { body } = require('express-validator');
const { idParam } = require('./common');

exports.sendRequest = [
  body('username').isString().trim().notEmpty().withMessage('Username is required'),
];

exports.userIdParam = [idParam('userId')];
