const { query } = require('../config/db');
const { featureCollection } = require('../utils/geojson');

// Builds one GeoJSON Feature per place, with the viewer's friends-only average.
// It averages per person first, then across people, so one prolific author cannot
// dominate. Only the viewer and their accepted friends are counted, and only the
// final numbers leave the database. $1 = viewer id, $2 = map id.
// With nearParam (the index of a lng placeholder, lat follows), each place also
// gets distanceM, its distance in metres on the earth's surface, and the list is
// sorted nearest first.
//
// Performance (see docs/performance.md): the filters are applied first (target),
// so a bounding box or a single place only pays for the places it returns, and
// every figure is reduced to one row per place before the final join. Ratings
// come from tables the database keeps up to date with triggers: place_ratings
// (each person's sum and count per place) and place_public (each place's public
// average), not from every entry and author row. The first version joined each place to
// every rating and then grouped, which took about 0.9 s for a map of 2,000
// places with 115,000 ratings.
// Fewer raters than this and the public average is hidden, so a single
// stranger's score can never be read off the map
const PUBLIC_MIN_RATERS = 3;

// The diary visibility rule (diary_visible_to in the database) as a set-based
// condition on the diaries row d, for the viewer in placeholder viewer
const diaryVisibleSql = (d, viewer) => `(
        ${d}.author_id = ${viewer}
        OR ${d}.visibility = 'map'
        OR ${d}.board_id IN (SELECT board_id FROM board_members WHERE user_id = ${viewer})
        OR (${d}.visibility = 'friends' AND (
              ${d}.author_id IN (SELECT friend_id FROM friend_pairs WHERE user_id = ${viewer})
           OR ${d}.board_id IN (SELECT bm.board_id FROM board_members bm
                                JOIN friend_pairs fp ON fp.friend_id = bm.user_id AND fp.user_id = ${viewer}))))`;

const pointSql = (i) => `ST_SetSRID(ST_MakePoint($${i}::float8, $${i + 1}::float8), 4326)::geography`;

// With limitParam (a placeholder index), only that many places are built, in
// the same order as the result; the cut happens before any averaging.
function featureSql(extraWhere = '', nearParam = null, limitParam = null) {
  const distance = nearParam && `ST_Distance(p.geom::geography, ${pointSql(nearParam)})`;
  const order = distance ? `${distance}, p.id` : 'p.name, p.id';
  return `
    WITH target AS (
      SELECT p.id, p.map_id, p.name, p.category, p.created_by, p.osm_id, p.geom
      FROM places p
      WHERE p.map_id = $2 ${extraWhere}${limitParam ? `
      ORDER BY ${order} LIMIT $${limitParam}` : ''}
    ),
    circle AS (
      SELECT $1::int AS user_id
      UNION
      SELECT friend_id FROM friend_pairs WHERE user_id = $1
    ),
    -- place_ratings holds each person's rating sum and count per place, kept
    -- up to date by triggers, so the per-person step is already done
    friend_avg AS (
      SELECT pr.place_id, AVG(pr.rating_sum::numeric / pr.rating_count) AS avg, COUNT(*)::int AS raters
      FROM circle c
      JOIN place_ratings pr ON pr.user_id = c.user_id
      JOIN target t         ON t.id = pr.place_id
      GROUP BY pr.place_id
    ),
    entry_count AS (
      SELECT e.place_id, COUNT(*)::int AS n
      FROM target t JOIN entries e ON e.place_id = t.id
      GROUP BY e.place_id
    ),
    -- Play mode: diaries here that this viewer may read. This is the rule in
    -- diary_visible_to() written out in place: a function with subqueries is
    -- run row by row, while written here each IN list is built once (about 12x
    -- faster for 13,000 diaries). tests/diaryVisibility.test.js checks both agree.
    diary_count AS (
      SELECT d.place_id, COUNT(*)::int AS n
      FROM target t JOIN diaries d ON d.place_id = t.id
      WHERE ${diaryVisibleSql('d', '$1')}
      GROUP BY d.place_id
    )
    SELECT json_build_object(
      'type', 'Feature',
      'id', p.id,
      'geometry', ST_AsGeoJSON(p.geom)::json,
      'properties', json_build_object(
        'id', p.id,
        'mapId', p.map_id,
        'name', p.name,
        'category', p.category,
        'createdBy', p.created_by,
        'osmId', p.osm_id,
        'diaryCount', COALESCE(dc.n, 0),
        'entryCount', COALESCE(ec.n, 0),
        'friendAvg', ROUND(fa.avg::numeric, 1),
        'friendCount', COALESCE(fa.raters, 0),
        'publicAvg', CASE WHEN pp.raters >= ${PUBLIC_MIN_RATERS} THEN ROUND(pp.avg, 1) END,
        'publicCount', COALESCE(pp.raters, 0)${distance ? `,
        'distanceM', ROUND(${distance})::int` : ''}
      )
    ) AS feature
    FROM target p
    LEFT JOIN friend_avg fa  ON fa.place_id = p.id
    -- Public average: every Pinty user who rated the same real-world spot on any
    -- map (same OpenStreetMap id, or same name within 50 m) and has not opted
    -- out, per person first, then across people. It is the same for every
    -- viewer, so the database keeps it in place_public, refreshed by triggers
    -- whenever a rating, a place or a sharing choice changes. Only the aggregate
    -- leaves here, and only once at least ${PUBLIC_MIN_RATERS} people have rated.
    LEFT JOIN place_public pp ON pp.place_id = p.id
    LEFT JOIN entry_count ec ON ec.place_id = p.id
    LEFT JOIN diary_count dc ON dc.place_id = p.id
    ORDER BY ${order}`;
}

// Optional filters: bbox [minLng, minLat, maxLng, maxLat]; near [lng, lat] adds
// distances and sorts nearest first; radius (metres, needs near) keeps only
// places within that distance. limit caps the number of places: when more
// match, the collection says so (truncated, total) and carries the standard
// GeoJSON bbox of the whole map, so a client can fit the map to every place
// and then load only the area in view.
async function list(viewerId, mapId, { bbox = null, near = null, radius = null, limit = null } = {}) {
  const params = [viewerId, mapId];
  const where = [];
  if (bbox) {
    const i = params.push(...bbox) - 3;
    where.push(`p.geom && ST_MakeEnvelope($${i}, $${i + 1}, $${i + 2}, $${i + 3}, 4326)`);
  }
  let nearParam = null;
  if (near) {
    nearParam = params.push(...near) - 1;
    if (radius) {
      const r = params.push(radius);
      where.push(`ST_DWithin(p.geom::geography, ${pointSql(nearParam)}, $${r}::float8)`);
    }
  }
  const extra = where.map((w) => `AND ${w}`).join(' ');
  const limitParam = limit ? params.push(limit + 1) : null;
  const { rows } = await query(featureSql(extra, nearParam, limitParam), params);
  if (!limit || rows.length <= limit) return featureCollection(rows.map((r) => r.feature));
  // More places than the limit: count them (same filters) and measure the map
  const filterParams = params.slice(1, limitParam - 1);
  const { rows: [stats] } = await query(
    `SELECT (SELECT COUNT(*)::int FROM places p WHERE p.map_id = $1 ${extra.replace(/\$(\d+)/g, (_, n) => `$${n - 1}`)}) AS total,
            ST_XMin(e) AS x1, ST_YMin(e) AS y1, ST_XMax(e) AS x2, ST_YMax(e) AS y2
     FROM (SELECT ST_Extent(geom) AS e FROM places WHERE map_id = $1) AS extent`,
    filterParams,
  );
  return {
    ...featureCollection(rows.slice(0, limit).map((r) => r.feature)),
    bbox: [stats.x1, stats.y1, stats.x2, stats.y2],
    truncated: true,
    total: stats.total,
  };
}

async function getFeature(viewerId, mapId, placeId) {
  const { rows } = await query(featureSql('AND p.id = $3'), [viewerId, mapId, placeId]);
  return rows[0]?.feature || null;
}

async function create(viewerId, mapId, { name, category, lng, lat, osmId = null }) {
  const { rows } = await query(
    `INSERT INTO places (map_id, created_by, name, category, geom, osm_id)
     VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326), $7)
     RETURNING id`,
    [mapId, viewerId, name, category, lng, lat, osmId],
  );
  return getFeature(viewerId, mapId, rows[0].id);
}

async function update(viewerId, place, { name, category, lng, lat }) {
  await query(
    `UPDATE places
     SET name     = COALESCE($2, name),
         category = COALESCE($3, category),
         geom     = CASE WHEN $4::float8 IS NULL THEN geom
                         ELSE ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326) END
     WHERE id = $1`,
    [place.id, name ?? null, category ?? null, lng ?? null, lat ?? null],
  );
  return getFeature(viewerId, place.map_id, place.id);
}

async function remove(placeId) {
  await query('DELETE FROM places WHERE id = $1', [placeId]);
}

module.exports = { list, getFeature, create, update, remove, diaryVisibleSql };
