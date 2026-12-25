const express = require('express');
const router = express.Router();
const rfidTagController = require('../controllers/rfidTagController');
const { protect, resolveTenant } = require('../middleware/auth');

router.use(protect, resolveTenant);

router.post('/generate', rfidTagController.generateTags);
router.post('/assign', rfidTagController.assignTag);
router.get('/lookup', rfidTagController.lookupByEpc);
router.get('/', rfidTagController.getTags);
router.get('/:id', rfidTagController.getTagById);
router.patch('/:id/replace', rfidTagController.replaceTag);
router.patch('/:id/status', rfidTagController.updateTagStatus);
router.delete('/:id', rfidTagController.deleteTag);
router.get('/:id/history', rfidTagController.getTagHistory);

module.exports = router;
