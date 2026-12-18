const express = require('express');
const controller = require('../controllers/members');
const rules = require('../validations/members');
const validate = require('../middlewares/validate');
const { loadMap, requireMapRole } = require('../middlewares/loadMapRole');

// Mounted at /api/maps/:mapId/members
const router = express.Router({ mergeParams: true });

router.get('/', rules.mapIdParam, validate, loadMap, requireMapRole('viewer'), controller.list);
router.post('/', rules.addMember, validate, loadMap, requireMapRole('owner'), controller.add);
router.patch('/:userId', rules.updateMember, validate, loadMap, requireMapRole('owner'), controller.updateRole);
router.delete('/:userId', rules.memberParams, validate, loadMap, requireMapRole('viewer'), controller.remove);

module.exports = router;
