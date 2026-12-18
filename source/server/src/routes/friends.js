const express = require('express');
const controller = require('../controllers/friends');
const rules = require('../validations/friends');
const validate = require('../middlewares/validate');
const requireAuth = require('../middlewares/requireAuth');

const router = express.Router();
router.use(requireAuth);

router.get('/', controller.list);
router.post('/requests', rules.sendRequest, validate, controller.sendRequest);
router.post('/requests/:userId/accept', rules.userIdParam, validate, controller.accept);
router.delete('/requests/:userId', rules.userIdParam, validate, controller.removeRequest);
router.delete('/:userId', rules.userIdParam, validate, controller.unfriend);

module.exports = router;
