const express = require('express');
const controller = require('../controllers/authors');
const rules = require('../validations/entries');
const validate = require('../middlewares/validate');
const { loadEntry, requireMapRole } = require('../middlewares/loadMapRole');

// Mounted at /api/entries/:entryId/authors
const router = express.Router({ mergeParams: true });

router.post('/', rules.addAuthor, validate, loadEntry, requireMapRole('viewer'), controller.add);
// "me" is matched before :userId
router.put('/me/rating', rules.setRating, validate, loadEntry, requireMapRole('viewer'), controller.setMyRating);
router.delete('/:userId', rules.authorParams, validate, loadEntry, requireMapRole('viewer'), controller.remove);

module.exports = router;
