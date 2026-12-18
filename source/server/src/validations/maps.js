const { body } = require('express-validator');
const { idParam } = require('./common');

const fields = (optional) => {
  const field = (name) => (optional ? body(name).optional() : body(name));
  return [
    field('title').isString().trim().isLength({ min: 1, max: 80 }).withMessage('Title is 1-80 characters'),
    body('description').optional().isString().trim().isLength({ max: 500 }).withMessage('Description is at most 500 characters'),
    body('visibility').optional().isIn(['private', 'shared']).withMessage('Visibility is private or shared'),
    body('color').optional().matches(/^#[0-9A-Fa-f]{6}$/).withMessage('Colour is a hex value like #E4572E'),
    body('icon').optional().isString().trim().isLength({ min: 1, max: 20 }).withMessage('Icon is 1-20 characters'),
  ];
};

exports.mapIdParam = [idParam('mapId')];
exports.createMap = fields(false);
exports.updateMap = [idParam('mapId'), ...fields(true)];
