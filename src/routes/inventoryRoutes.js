const express = require('express');
const router = express.Router();
const inventoryController = require('../controllers/inventoryController');
const { protect, resolveTenant } = require('../middleware/auth');

router.use(protect, resolveTenant);

router.get('/', inventoryController.getInventorySummary);
router.post('/stock-in', inventoryController.stockIn);
router.post('/stock-out', inventoryController.stockOut);
router.post('/adjustment', inventoryController.adjustStock);
router.post('/verification', inventoryController.verifyInventory);
router.get('/history', inventoryController.getInventoryHistory);

module.exports = router;
