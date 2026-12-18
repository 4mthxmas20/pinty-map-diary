const express = require('express');
const controller = require('../controllers/maps');
const rules = require('../validations/maps');
const validate = require('../middlewares/validate');
const requireAuth = require('../middlewares/requireAuth');
const { loadMap, requireMapRole } = require('../middlewares/loadMapRole');
const membersRouter = require('./members');
const placesRouter = require('./places');

const router = express.Router();
router.use(requireAuth);

router.get('/', controller.list);
router.post('/', rules.createMap, validate, controller.create);
router.get('/:mapId', rules.mapIdParam, validate, loadMap, requireMapRole('viewer'), controller.get);
router.patch('/:mapId', rules.updateMap, validate, loadMap, requireMapRole('owner'), controller.update);
router.delete('/:mapId', rules.mapIdParam, validate, loadMap, requireMapRole('owner'), controller.remove);

router.use('/:mapId/members', membersRouter);
router.use('/:mapId/places', placesRouter.nested);

module.exports = router;
