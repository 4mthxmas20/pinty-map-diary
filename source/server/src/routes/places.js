const express = require('express');
const controller = require('../controllers/places');
const entriesController = require('../controllers/entries');
const rules = require('../validations/places');
const entryRules = require('../validations/entries');
const sessionRules = require('../validations/sessions');
const sessionsController = require('../controllers/sessions');
const diaryRules = require('../validations/diaries');
const diariesController = require('../controllers/diaries');
const validate = require('../middlewares/validate');
const requireAuth = require('../middlewares/requireAuth');
const { loadMap, loadPlace, requireMapRole } = require('../middlewares/loadMapRole');

// Mounted at /api/maps/:mapId/places
const nested = express.Router({ mergeParams: true });
nested.get('/', rules.listPlaces, validate, loadMap, requireMapRole('viewer'), controller.list);
nested.post('/', rules.createPlace, validate, loadMap, requireMapRole('editor'), controller.create);

// Mounted at /api/places
const router = express.Router();
router.use(requireAuth);
router.get('/:placeId', rules.placeIdParam, validate, loadPlace, requireMapRole('viewer'), controller.get);
router.patch('/:placeId', rules.updatePlace, validate, loadPlace, requireMapRole('editor'), controller.update);
router.delete('/:placeId', rules.placeIdParam, validate, loadPlace, requireMapRole('editor'), controller.remove);
router.get('/:placeId/entries', entryRules.listEntries, validate, loadPlace, requireMapRole('viewer'),
  entriesController.listForPlace);
router.post('/:placeId/entries', entryRules.createEntry, validate, loadPlace, requireMapRole('editor'),
  entriesController.create);
// Dining sessions start from a place; only people who can write entries can start one
router.get('/:placeId/dining-friends', rules.placeIdParam, validate, loadPlace, requireMapRole('editor'),
  sessionsController.invitable);
router.post('/:placeId/sessions', sessionRules.start, validate, loadPlace, requireMapRole('editor'),
  sessionsController.start);
// Play mode: diaries (readers filtered by each diary's visibility) and shared boards
router.get('/:placeId/diaries', rules.placeIdParam, validate, loadPlace, requireMapRole('viewer'),
  diariesController.listForPlace);
router.post('/:placeId/diaries', diaryRules.createDiary, validate, loadPlace, requireMapRole('editor'),
  diariesController.create);
router.post('/:placeId/boards', diaryRules.startBoard, validate, loadPlace, requireMapRole('editor'),
  diariesController.startBoard);

module.exports = router;
module.exports.nested = nested;
