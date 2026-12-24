const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect, authorize('admin'));

router.get('/dashboard', adminController.getDashboard);
router.get('/clients', adminController.getAssignedClients);
router.get('/clients/:id', adminController.getClientDetails);
router.patch('/clients/:id', adminController.updateAssignedClient);
router.post('/clients/:id/impersonate', adminController.impersonateClient);
router.get('/activity', adminController.getAssignedActivity);
router.get('/notifications', adminController.getNotifications);
router.post('/notifications', adminController.sendNotification);
router.patch('/notifications/:id/read', adminController.markNotificationRead);

module.exports = router;
