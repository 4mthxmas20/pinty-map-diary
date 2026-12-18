const express = require('express');
const controller = require('../controllers/entries');
const rules = require('../validations/entries');
const validate = require('../middlewares/validate');
const requireAuth = require('../middlewares/requireAuth');
const { loadEntry, requireMapRole } = require('../middlewares/loadMapRole');
const authorsRouter = require('./authors');

// Mounted at /api/entries
const router = express.Router();
router.use(requireAuth);

router.get('/:entryId', rules.entryIdParam, validate, loadEntry, requireMapRole('viewer'), controller.get);
// Co-authorship is checked in the controller, after the map is known to be visible
router.patch('/:entryId', rules.updateEntry, validate, loadEntry, requireMapRole('viewer'), controller.update);
router.delete('/:entryId', rules.entryIdParam, validate, loadEntry, requireMapRole('editor'), controller.remove);

router.use('/:entryId/authors', authorsRouter);

module.exports = router;
