const express = require('express');
const router = express.Router();
const scanningController = require('../controllers/scanningController');
const { protect, resolveTenant } = require('../middleware/auth');

router.use(protect, resolveTenant);

router.get('/readers', scanningController.getReaders);
router.post('/readers', scanningController.registerReader);
router.patch('/readers/:id', scanningController.updateReader);

router.post('/scan-sessions', scanningController.startScanSession);
router.post('/scan-sessions/:id/records', scanningController.submitScanRecords);
router.post('/scan-sessions/:id/complete', scanningController.completeScanSession);
router.get('/scan-sessions', scanningController.getScanSessions);
router.get('/scan-sessions/:id', scanningController.getScanSessionById);

module.exports = router;
