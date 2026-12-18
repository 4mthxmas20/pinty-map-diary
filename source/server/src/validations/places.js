const { body, query } = require('express-validator');
const { CATEGORIES, idParam } = require('./common');

exports.listPlaces = [
  idParam('mapId'),
  query('bbox').optional().custom((value) => {
    const n = String(value).split(',').map(Number);
    const valid = n.length === 4 && n.every(Number.isFinite)
      && n[0] >= -180 && n[2] <= 180 && n[1] >= -90 && n[3] <= 90 && n[0] <= n[2] && n[1] <= n[3];
    if (!valid) throw new Error('bbox is minLng,minLat,maxLng,maxLat');
    return true;
  }),
  // Location-based: sort by distance from the viewer, optionally within a radius
  query('near').optional().custom((value) => {
    const n = String(value).split(',').map(Number);
    const valid = n.length === 2 && n.every(Number.isFinite) && Math.abs(n[0]) <= 180 && Math.abs(n[1]) <= 90;
    if (!valid) throw new Error('near is lng,lat');
    return true;
  }),
  query('limit').optional().isInt({ min: 1, max: 5000 }).withMessage('limit is 1-5000'),
  query('radius').optional().isInt({ min: 1, max: 100000 }).withMessage('radius is 1-100000 metres')
    .bail().custom((value, { req }) => {
      if (!req.query.near) throw new Error('radius needs near');
      return true;
    }),
];

exports.createPlace = [
  idParam('mapId'),
  body('name').isString().trim().isLength({ min: 1, max: 80 }).withMessage('Name is 1-80 characters'),
  body('category').isIn(CATEGORIES).withMessage('Choose a category'),
  body('lng').isFloat({ min: -180, max: 180 }).withMessage('Longitude is -180 to 180').toFloat(),
  body('lat').isFloat({ min: -90, max: 90 }).withMessage('Latitude is -90 to 90').toFloat(),
  // Set when the place was added by tapping a shop on the basemap
  body('osmId').optional({ values: 'null' }).isInt({ min: 1, max: Number.MAX_SAFE_INTEGER })
    .withMessage('osmId is a positive integer').toInt(),
];

exports.updatePlace = [
  idParam('placeId'),
  body('name').optional().isString().trim().isLength({ min: 1, max: 80 }).withMessage('Name is 1-80 characters'),
  body('category').optional().isIn(CATEGORIES).withMessage('Choose a category'),
  body('lng').optional().isFloat({ min: -180, max: 180 }).withMessage('Longitude is -180 to 180').toFloat(),
  body('lat').optional().isFloat({ min: -90, max: 90 }).withMessage('Latitude is -90 to 90').toFloat(),
  body().custom((value = {}) => {
    if ((value.lng === undefined) !== (value.lat === undefined)) throw new Error('Send lng and lat together');
    return true;
  }),
];

exports.placeIdParam = [idParam('placeId')];
