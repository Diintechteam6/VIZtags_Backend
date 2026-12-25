const express = require('express');
const router = express.Router();
const printingController = require('../controllers/printingController');
const { protect, resolveTenant } = require('../middleware/auth');

router.use(protect, resolveTenant);

router.get('/printers', printingController.getPrinters);
router.post('/printers', printingController.registerPrinter);
router.patch('/printers/:id', printingController.updatePrinter);
router.delete('/printers/:id', printingController.deletePrinter);

router.post('/print-jobs', printingController.createPrintJob);
router.get('/print-jobs', printingController.getPrintJobs);
router.get('/print-jobs/:id', printingController.getPrintJobById);
router.patch('/print-jobs/:id/status', printingController.updatePrintJobStatus);
router.post('/print-jobs/:id/retry', printingController.retryPrintJob);
router.delete('/print-jobs/:id', printingController.deletePrintJob);

module.exports = router;
