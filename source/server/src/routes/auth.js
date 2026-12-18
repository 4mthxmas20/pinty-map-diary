const express = require('express');
const controller = require('../controllers/auth');
const rules = require('../validations/auth');
const validate = require('../middlewares/validate');
const requireAuth = require('../middlewares/requireAuth');
const google = require('../controllers/google');

const router = express.Router();

router.post('/register', rules.register, validate, controller.register);
router.post('/login', rules.login, validate, controller.login);
router.post('/logout', requireAuth, controller.logout);
router.get('/me', requireAuth, controller.me);
router.get('/session', controller.session);

// Sign in with Google
router.get('/providers', google.providers);
router.get('/google', google.start);
router.get('/google/callback', google.callback);
router.get('/google/pending', google.pending);
router.post('/google/complete', rules.googleComplete, validate, google.complete);

module.exports = router;
