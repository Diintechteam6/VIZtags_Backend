const express = require('express');
const router = express.Router();
const clientOps = require('../controllers/clientOperationsController');
const { protect, resolveTenant } = require('../middleware/auth');

router.use(protect, resolveTenant);

router.get('/client/dashboard', clientOps.getClientDashboard);
router.get('/client/settings', clientOps.getBusinessSettings);
router.put('/client/settings', clientOps.updateBusinessSettings);

router.get('/locations', clientOps.getLocations);
router.post('/locations', clientOps.createLocation);
router.put('/locations/:id', clientOps.updateLocation);
router.delete('/locations/:id', clientOps.deleteLocation);

router.get('/reports/summary', clientOps.getReportsSummary);
router.get('/reports/export', clientOps.exportReportCsv);

router.get('/notifications', clientOps.getNotifications);
router.post('/notifications/support-request', clientOps.sendSupportRequest);
router.patch('/notifications/read-all', clientOps.markAllNotificationsRead);
router.patch('/notifications/:id/read', clientOps.markNotificationRead);
router.delete('/notifications/:id', clientOps.deleteNotification);

router.get('/audit-logs', clientOps.getClientAuditLogs);

router.get('/checkout/customer-lookup', clientOps.lookupCustomer);
router.get('/checkout/invoices', clientOps.getInvoices);
router.post('/checkout', clientOps.createCheckoutInvoice);
router.post('/checkout/invoices/:id/return', clientOps.returnInvoice);

router.get('/store/products', clientOps.getStoreProducts);
router.get('/store/orders', clientOps.getStoreOrders);
router.post('/store/orders', clientOps.createStoreOrder);

module.exports = router;
