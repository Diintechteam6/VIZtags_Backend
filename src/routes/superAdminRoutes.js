const express = require('express');
const router = express.Router();
const superAdminController = require('../controllers/superAdminController');
const { protect, authorize } = require('../middleware/auth');

router.use(protect, authorize('superadmin'));

router.get('/dashboard', superAdminController.getDashboard);
router.post('/admins', superAdminController.createAdmin);
router.get('/admins', superAdminController.listAdmins);
router.patch('/admins/:id', superAdminController.updateAdmin);
router.delete('/admins/:id', superAdminController.deleteAdmin);
router.post('/admins/:id/impersonate', superAdminController.impersonateAdmin);
router.get('/clients', superAdminController.listClients);
router.get('/clients/:id/analytics', superAdminController.getClientAnalytics);
router.post('/clients', superAdminController.createClient);
router.patch('/clients/:id', superAdminController.updateClient);
router.patch('/clients/:id/status', superAdminController.updateClientStatus);
router.delete('/clients/:id', superAdminController.deleteClient);
router.post('/clients/:id/impersonate', superAdminController.impersonateClient);
router.get('/settings', superAdminController.getPlatformSettings);
router.put('/settings', superAdminController.updatePlatformSettings);
router.get('/audit-logs', superAdminController.getSystemAuditLogs);
router.get('/notifications', superAdminController.getNotifications);
router.post('/notifications', superAdminController.sendNotification);
router.patch('/notifications/:id/read', superAdminController.markNotificationRead);
router.patch('/notifications/:id/ticket-status', superAdminController.updateTicketStatus);
router.get('/store-orders', superAdminController.getAllStoreOrders);
router.patch('/store-orders/:id/status', superAdminController.updateSuperAdminStoreOrderStatus);
router.get('/store-products', superAdminController.listStoreProducts);
router.post('/store-products', superAdminController.createStoreProduct);
router.put('/store-products/:id', superAdminController.updateStoreProduct);
router.delete('/store-products/:id', superAdminController.deleteStoreProduct);
router.get('/store-categories', superAdminController.listStoreCategories);
router.post('/store-categories', superAdminController.createStoreCategory);
router.put('/store-categories/:id', superAdminController.updateStoreCategory);
router.delete('/store-categories/:id', superAdminController.deleteStoreCategory);

module.exports = router;
