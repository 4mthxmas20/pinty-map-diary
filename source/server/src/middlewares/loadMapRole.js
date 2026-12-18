const { query } = require('../config/db');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { RANK, getMapRole } = require('../services/permissions');

const toId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
};

// The loaders below resolve which map a request touches and set req.mapId,
// so every route shares the single requireMapRole check.

const loadMap = (req, res, next) => {
  req.mapId = toId(req.params.mapId);
  if (!req.mapId) return next(new ApiError(404, 'NOT_FOUND', 'Map not found'));
  next();
};

const loadPlace = catchAsync(async (req, res, next) => {
  const placeId = toId(req.params.placeId);
  const { rows } = placeId
    ? await query('SELECT id, map_id, created_by FROM places WHERE id = $1', [placeId])
    : { rows: [] };
  if (!rows[0]) throw new ApiError(404, 'NOT_FOUND', 'Place not found');
  req.place = rows[0];
  req.mapId = rows[0].map_id;
  next();
});

const loadEntry = catchAsync(async (req, res, next) => {
  const entryId = toId(req.params.entryId);
  const { rows } = entryId
    ? await query(
      `SELECT e.id, e.place_id, e.created_by, p.map_id
       FROM entries e JOIN places p ON p.id = e.place_id
       WHERE e.id = $1`,
      [entryId],
    )
    : { rows: [] };
  if (!rows[0]) throw new ApiError(404, 'NOT_FOUND', 'Entry not found');
  req.entry = rows[0];
  req.mapId = rows[0].map_id;
  next();
});

// No access → 404 so the map's existence is not revealed; too low a role → 403
const requireMapRole = (minRole) => catchAsync(async (req, res, next) => {
  const role = await getMapRole(req.session.userId, req.mapId);
  if (!role) throw new ApiError(404, 'NOT_FOUND', 'Map not found');
  if (RANK[role] < RANK[minRole]) throw new ApiError(403, 'FORBIDDEN', 'Insufficient role');
  req.mapRole = role;
  next();
});

module.exports = { toId, loadMap, loadPlace, loadEntry, requireMapRole };
