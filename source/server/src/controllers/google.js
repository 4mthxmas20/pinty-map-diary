const google = require('../services/google');
const users = require('../services/users');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { startSession } = require('./auth');

const PENDING_TTL_MS = 15 * 60 * 1000;
const CALLBACK_PATH = '/api/auth/google/callback';

const saveSession = (req) => new Promise((resolve, reject) => {
  req.session.save((err) => (err ? reject(err) : resolve()));
});

// Login page messages are keyed by this code (see client/js/views/auth.js)
const failTo = (res, code) => res.redirect(303, `/#/login?error=${code}`);

// A valid username suggestion from the Google email, e.g. "Mary.Lee@x" → "Mary_Lee"
function suggestUsername(email) {
  const base = email.split('@')[0].replace(/[^A-Za-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return (base.length >= 3 ? base : `${base}_user`).slice(0, 20);
}

exports.providers = (req, res) => {
  res.json({ google: google.isConfigured() });
};

exports.start = catchAsync(async (req, res) => {
  if (!google.isConfigured()) throw new ApiError(404, 'NOT_FOUND', 'Google sign-in is not enabled');
  const origin = env.publicUrl || `${req.protocol}://${req.get('host')}`;
  const { url, flow } = google.startLogin(`${origin}${CALLBACK_PATH}`);
  req.session.googleFlow = flow;
  await saveSession(req);
  res.redirect(303, url);
});

exports.callback = catchAsync(async (req, res) => {
  const flow = req.session.googleFlow;
  delete req.session.googleFlow;
  const { code, state, error } = req.query;
  if (error === 'access_denied') return failTo(res, 'google_cancelled');
  if (!flow || typeof code !== 'string' || typeof state !== 'string' || state !== flow.state) {
    return failTo(res, 'google_failed');
  }

  let profile;
  try {
    profile = await google.finishLogin(code, flow);
  } catch (err) {
    console.warn('Google sign-in failed:', err.message);
    return failTo(res, 'google_failed');
  }

  const existing = await users.findByGoogleSub(profile.sub);
  if (existing) {
    await startSession(req, existing.id);
    return res.redirect(303, '/#/');
  }
  // Never attach Google to an existing account by email: anyone can register
  // an unverified email here, so that would let them pre-hijack the account.
  if (await users.emailTaken(profile.email)) return failTo(res, 'google_email_taken');

  req.session.googlePending = { ...profile, expiresAt: Date.now() + PENDING_TTL_MS };
  await saveSession(req);
  res.redirect(303, '/#/register/google');
});

const livePending = (req) => {
  const pending = req.session.googlePending;
  return pending && pending.expiresAt >= Date.now() ? pending : null;
};

function pendingProfile(req) {
  const pending = livePending(req);
  if (!pending) throw new ApiError(404, 'NOT_FOUND', 'No Google sign-in in progress. Please start again.');
  return pending;
}

// Public check like /auth/session: 200 with the profile, or null when there is none
exports.pending = (req, res) => {
  const pending = livePending(req);
  res.json({
    pending: pending && {
      email: pending.email,
      displayName: pending.name.slice(0, 40),
      suggestedUsername: suggestUsername(pending.email),
    },
  });
};

exports.complete = catchAsync(async (req, res) => {
  const pending = pendingProfile(req);
  let user;
  try {
    user = await users.createGoogleUser({
      username: req.body.username,
      displayName: req.body.displayName,
      email: pending.email,
      googleSub: pending.sub,
    });
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'users_username_key') {
      throw new ApiError(409, 'CONFLICT', 'That username is already taken',
        [{ field: 'username', message: 'That username is already taken' }]);
    }
    if (err.code === '23505') throw new ApiError(409, 'CONFLICT', 'This Google account or email is already registered');
    throw err;
  }
  await startSession(req, user.id);
  res.status(201).json({ user });
});

exports.suggestUsername = suggestUsername;
