const users = require('../services/users');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');

const SESSION_COOKIE = 'pinty.sid';

// Issue a fresh session id on login/registration to prevent session fixation
function startSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

exports.register = catchAsync(async (req, res) => {
  const { username, email, password, displayName } = req.body;
  let user;
  try {
    user = await users.createUser({ username, email, password, displayName });
  } catch (err) {
    if (err.code === '23505') {
      const field = err.constraint === 'users_email_key' ? 'email' : 'username';
      throw new ApiError(409, 'CONFLICT', `That ${field} is already taken`, [{ field, message: `That ${field} is already taken` }]);
    }
    throw err;
  }
  await startSession(req, user.id);
  res.status(201).json({ user });
});

exports.login = catchAsync(async (req, res) => {
  const user = await users.verifyCredentials(req.body.username, req.body.password);
  if (!user) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect username or password');
  await startSession(req, user.id);
  res.json({ user });
});

exports.logout = (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie(SESSION_COOKIE);
    res.status(204).end();
  });
};

exports.me = catchAsync(async (req, res) => {
  const user = await users.findById(req.session.userId);
  if (!user) {
    // The account was deleted while the session lived on
    req.session.destroy(() => {});
    throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in');
  }
  res.json({ user });
});

// Public boot check: 200 with user or null, so a logged-out visit logs no failed request
exports.session = catchAsync(async (req, res) => {
  const user = req.session.userId ? await users.findById(req.session.userId) : null;
  res.json({ user });
});

// The signed-in user's own settings: public-rating opt-out and the map's rating scope
exports.updatePreferences = catchAsync(async (req, res) => {
  const user = await users.updatePreferences(req.session.userId, req.body);
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Please log in');
  res.json({ user });
});

exports.SESSION_COOKIE = SESSION_COOKIE;
exports.startSession = startSession;
