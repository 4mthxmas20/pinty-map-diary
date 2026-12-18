const path = require('path');
const express = require('express');
const helmet = require('helmet');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const rateLimit = require('express-rate-limit');

const env = require('./config/env');
const { pool } = require('./config/db');
const ApiError = require('./utils/ApiError');
const requireJson = require('./middlewares/requireJson');
const errorHandler = require('./middlewares/errorHandler');
const { serverTiming } = require('./middlewares/serverTiming');
const { SESSION_COOKIE } = require('./controllers/auth');

// The readable source files, or the built bundle (STATIC_DIR=dist, see
// scripts/buildStatic.js) so the end-to-end tests can run what Vercel serves
const CLIENT_DIR = process.env.STATIC_DIR
  ? path.resolve(process.env.STATIC_DIR)
  : path.join(__dirname, '..', '..', 'client');
const MAP_CDN = 'https://unpkg.com';
const TILE_HOSTS = ['https://tiles.openfreemap.org'];
// Ably's Server-Sent Events endpoint (and its fallbacks) for live dining sessions
// rest.ably.io: shared boards publish live pen strokes from the browser
const REALTIME_HOSTS = ['https://realtime.ably.io', 'https://rest.ably.io', 'https://*.ably-realtime.com'];

const app = express();

// 1. Render terminates HTTPS at its proxy; without this the secure cookie is never sent
app.set('trust proxy', 1);

// Server-Timing (app and database time) on every API response
app.use('/api', serverTiming);

// API responses are personal (friends-only averages, private diaries), so no
// shared cache (CDN, proxy) may store them. The browser may keep a copy but must
// ask first: Express answers that with 304 when the ETag still matches, so an
// unchanged list costs a few hundred bytes instead of the whole body.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'private, no-cache');
  next();
});

// 2. Security headers. MapLibre needs its CDN, the basemap hosts and blob: workers.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", MAP_CDN],
      styleSrc: ["'self'", MAP_CDN],
      imgSrc: ["'self'", 'data:', 'blob:', ...TILE_HOSTS],
      connectSrc: ["'self'", ...TILE_HOSTS, ...REALTIME_HOSTS],
      fontSrc: ["'self'", ...TILE_HOSTS],
      workerSrc: ["'self'", 'blob:'],
      childSrc: ['blob:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
}));

// Health check before sessions, so probes never create session rows
app.use('/api/health', require('./routes/health'));

// 3. Cap request bodies. Diaries carry hand drawings, so they get more room.
app.use(['/api/places/:placeId/diaries', '/api/diaries'], express.json({ limit: '1mb' }));
app.use(express.json({ limit: '100kb' }));

// 4. Sessions stored in PostgreSQL, so they survive restarts
app.use(session({
  store: new PgSession({
    pool,
    createTableIfMissing: true,
    // Pruning runs on a timer; tests turn it off so Jest can exit cleanly
    pruneSessionInterval: env.isTest ? false : 60,
  }),
  name: SESSION_COOKIE,
  secret: env.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
}));

// 5. Front end
app.use(express.static(CLIENT_DIR));

// 6. Slow down password guessing
app.use('/api/auth', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.authRateLimit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } },
}));

// 7. API routes; every write must be JSON
app.use('/api', requireJson);
app.use('/api/auth', require('./routes/auth'));
app.use('/api/me', require('./routes/me'));
app.use('/api/friends', require('./routes/friends'));
app.use('/api/maps', require('./routes/maps'));
app.use('/api/places', require('./routes/places'));
app.use('/api/entries', require('./routes/entries'));
app.use('/api/sessions', require('./routes/sessions'));
app.use('/api/diaries', require('./routes/diaries').diaries);
app.use('/api/boards', require('./routes/diaries').boards);

// 8. Unknown API paths get JSON, not an HTML page
app.use('/api', (req, res, next) => next(new ApiError(404, 'NOT_FOUND', 'No such endpoint')));

// 9. Single error exit
app.use(errorHandler);

module.exports = app;
