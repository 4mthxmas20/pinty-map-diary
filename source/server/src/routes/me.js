const express = require('express');
const controller = require('../controllers/auth');
const rules = require('../validations/auth');
const validate = require('../middlewares/validate');
const requireAuth = require('../middlewares/requireAuth');
const sessions = require('../controllers/sessions');
const diaries = require('../controllers/diaries');

// The signed-in user's own settings. Kept out of /api/auth so changing them
// does not count against the login rate limit.
const router = express.Router();

router.patch('/preferences', requireAuth, rules.preferences, validate, controller.updatePreferences);
// Dining sessions the user is in right now, and a token for live updates
router.get('/sessions', requireAuth, sessions.mine);
router.get('/boards', requireAuth, diaries.mine);
router.get('/realtime', requireAuth, sessions.realtimeToken);

module.exports = router;
