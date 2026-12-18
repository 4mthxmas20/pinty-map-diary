const { body } = require('express-validator');
const { idParam } = require('./common');

const role = () => body('role').isIn(['editor', 'viewer']).withMessage('Role is editor or viewer');

exports.mapIdParam = [idParam('mapId')];
exports.addMember = [
  idParam('mapId'),
  body('userId').isInt({ min: 1, max: 2147483647 }).withMessage('userId must be a positive integer').toInt(),
  role(),
];
exports.updateMember = [idParam('mapId'), idParam('userId'), role()];
exports.memberParams = [idParam('mapId'), idParam('userId')];
