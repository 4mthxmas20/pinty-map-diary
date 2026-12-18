const express = require('express');
const controller = require('../controllers/sessions');
const rules = require('../validations/sessions');
const validate = require('../middlewares/validate');
const requireAuth = require('../middlewares/requireAuth');
const { requireMapRole } = require('../middlewares/loadMapRole');

// Mounted at /api/sessions. Every route: the session's map must still be
// visible to the caller, and the caller must be at the table.
const router = express.Router();
router.use(requireAuth);
const member = [controller.load, requireMapRole('viewer'), controller.requireMember];

router.get('/:sessionId', rules.sessionIdParam, validate, ...member, controller.get);
router.post('/:sessionId/members', rules.invite, validate, ...member, controller.invite);
router.delete('/:sessionId/members/:userId', rules.removeMember, validate, ...member, controller.removeMember);
router.post('/:sessionId/dishes', rules.addDish, validate, ...member, controller.addDish);
router.delete('/:sessionId/dishes/:dishId', rules.dishIdParams, validate, ...member, controller.removeDish);
router.put('/:sessionId/dishes/:dishId/rating', rules.rateDish, validate, ...member, controller.rateDish);
router.post('/:sessionId/finish', rules.sessionIdParam, validate, ...member, controller.finish);
router.put('/:sessionId/overall', rules.rateOverall, validate, ...member, controller.rateOverall);
router.post('/:sessionId/close', rules.close, validate, ...member, controller.close);

module.exports = router;
