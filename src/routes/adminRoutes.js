const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect, authorize('admin'));

router.get('/dashboard', adminController.getDashboard);
router.get('/clients', adminController.getAssignedClients);
router.get('/clients/:id', adminController.getClientDetails);
router.patch('/clients/:id', adminController.updateAssignedClient);
router.get('/activity', adminController.getAssignedActivity);

module.exports = router;
