const Printer = require('../models/Printer');
const PrintJob = require('../models/PrintJob');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const { dispatchPrintJob } = require('../services/hardwareService');
const { logAudit } = require('../utils/auditLogger');
const { createNotification } = require('../utils/notificationHelper');

// GET /api/v1/printers
exports.getPrinters = async (req, res, next) => {
  try {
    const printers = await Printer.find({ clientId: req.clientId }).sort({ createdAt: -1 });
    res.json({ success: true, printers });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/printers
exports.registerPrinter = async (req, res, next) => {
  try {
    const { printerName, manufacturer, model, connectionType, connectionConfig, supportedFormats } = req.body;
    if (!printerName) {
      return res.status(400).json({ success: false, message: 'printerName is required' });
    }

    const printer = await Printer.create({
      clientId: req.clientId,
      printerName,
      manufacturer,
      model,
      connectionType,
      connectionConfig,
      supportedFormats,
      status: 'online',
    });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'REGISTER_PRINTER',
      module: 'printing',
      entityId: printer._id,
      details: { printerName, model, connectionType },
    });

    res.status(201).json({ success: true, printer });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/printers/:id
exports.updatePrinter = async (req, res, next) => {
  try {
    const printer = await Printer.findOneAndUpdate(
      { _id: req.params.id, clientId: req.clientId },
      req.body,
      { new: true, runValidators: true }
    );
    if (!printer) {
      return res.status(404).json({ success: false, message: 'Printer not found' });
    }
    res.json({ success: true, printer });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/print-jobs
exports.createPrintJob = async (req, res, next) => {
  try {
    const { printerId, productId, rfidTagId, EPC, labelFormat = '50x25mm' } = req.body;
    if (!printerId || !productId) {
      return res.status(400).json({ success: false, message: 'printerId and productId are required' });
    }

    const [printer, product] = await Promise.all([
      Printer.findOne({ _id: printerId, clientId: req.clientId }),
      Product.findOne({ _id: productId, clientId: req.clientId }),
    ]);

    if (!printer) return res.status(404).json({ success: false, message: 'Printer not found' });
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });

    let tag = null;
    if (rfidTagId) {
      tag = await RfidTag.findOne({ _id: rfidTagId, clientId: req.clientId });
    } else if (EPC) {
      tag = await RfidTag.findOne({ clientId: req.clientId, EPC: EPC.toUpperCase() });
    } else {
      tag = await RfidTag.findOne({ clientId: req.clientId, productId: product._id, status: 'active' });
    }

    const targetEpc = tag ? tag.EPC : EPC ? EPC.toUpperCase() : null;
    if (!targetEpc) {
      return res.status(400).json({
        success: false,
        message: 'No RFID EPC found for this product. Please assign or generate an RFID tag first.',
      });
    }

    const job = await PrintJob.create({
      clientId: req.clientId,
      printerId: printer._id,
      productId: product._id,
      rfidTagId: tag ? tag._id : null,
      EPC: targetEpc,
      labelFormat,
      status: 'encoding',
      printedBy: req.user._id,
    });

    const dispatchResult = await dispatchPrintJob(printer, {
      productName: product.productName,
      SKU: product.SKU,
      EPC: targetEpc,
      labelFormat,
      price: product.sellingPrice,
    });

    job.zplCommand = dispatchResult.zplCommand;
    job.encodeVerified = dispatchResult.encodeVerified;

    if (dispatchResult.success) {
      job.status = 'completed';
      job.completedAt = new Date();
      printer.lastUsedAt = new Date();
      printer.status = 'online';
      await printer.save();
    } else {
      job.status = 'failed';
      job.errorMessage = dispatchResult.errorMessage || 'Hardware print/encode failed';
      printer.status = 'error';
      await printer.save();

      await createNotification({
        clientId: req.clientId,
        type: 'print_failure',
        title: 'RFID Print Job Failed',
        message: `Printer "${printer.printerName}" failed to encode/print EPC ${targetEpc}: ${job.errorMessage}`,
        entityId: job._id,
      });
    }

    await job.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'PRINT_RFID_LABEL',
      module: 'printing',
      entityId: job._id,
      details: { EPC: targetEpc, status: job.status, mode: dispatchResult.mode },
    });

    const populated = await PrintJob.findById(job._id)
      .populate('printerId', 'printerName model connectionType')
      .populate('productId', 'productName SKU')
      .populate('printedBy', 'name email');

    res.status(201).json({
      success: true,
      hardwareMode: dispatchResult.mode,
      printJob: populated,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/print-jobs
exports.getPrintJobs = async (req, res, next) => {
  try {
    const jobs = await PrintJob.find({ clientId: req.clientId })
      .populate('printerId', 'printerName model')
      .populate('productId', 'productName SKU')
      .populate('printedBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({ success: true, printJobs: jobs });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/print-jobs/:id
exports.getPrintJobById = async (req, res, next) => {
  try {
    const job = await PrintJob.findOne({ _id: req.params.id, clientId: req.clientId })
      .populate('printerId', 'printerName model connectionType')
      .populate('productId', 'productName SKU')
      .populate('printedBy', 'name email');
    if (!job) {
      return res.status(404).json({ success: false, message: 'Print job not found' });
    }
    res.json({ success: true, printJob: job });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/print-jobs/:id/status
exports.updatePrintJobStatus = async (req, res, next) => {
  try {
    const { status, errorMessage, encodeVerified } = req.body;
    const job = await PrintJob.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!job) {
      return res.status(404).json({ success: false, message: 'Print job not found' });
    }

    if (status) job.status = status;
    if (errorMessage !== undefined) job.errorMessage = errorMessage;
    if (encodeVerified !== undefined) job.encodeVerified = encodeVerified;
    if (status === 'completed') job.completedAt = new Date();

    await job.save();
    res.json({ success: true, printJob: job });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/print-jobs/:id/retry
exports.retryPrintJob = async (req, res, next) => {
  try {
    const job = await PrintJob.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!job) {
      return res.status(404).json({ success: false, message: 'Print job not found' });
    }

    const [printer, product] = await Promise.all([
      Printer.findOne({ _id: job.printerId, clientId: req.clientId }),
      Product.findOne({ _id: job.productId, clientId: req.clientId }),
    ]);

    job.retryCount += 1;
    job.status = 'retrying';
    const dispatchResult = await dispatchPrintJob(printer, {
      productName: product?.productName,
      SKU: product?.SKU,
      EPC: job.EPC,
      labelFormat: job.labelFormat,
      price: product?.sellingPrice,
    });

    job.encodeVerified = dispatchResult.encodeVerified;
    if (dispatchResult.success) {
      job.status = 'completed';
      job.errorMessage = '';
      job.completedAt = new Date();
    } else {
      job.status = 'failed';
      job.errorMessage = dispatchResult.errorMessage || 'Retry failed';
    }
    await job.save();

    res.json({ success: true, printJob: job });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/printers/:id
exports.deletePrinter = async (req, res, next) => {
  try {
    const printer = await Printer.findOneAndDelete({ _id: req.params.id, clientId: req.clientId });
    if (!printer) {
      return res.status(404).json({ success: false, message: 'Printer not found' });
    }
    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'DELETE_PRINTER',
      module: 'printing',
      entityId: printer._id,
      details: { printerName: printer.printerName },
    });
    res.json({ success: true, message: 'Printer deleted' });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/print-jobs/:id
exports.deletePrintJob = async (req, res, next) => {
  try {
    const job = await PrintJob.findOneAndDelete({ _id: req.params.id, clientId: req.clientId });
    if (!job) {
      return res.status(404).json({ success: false, message: 'Print job not found' });
    }
    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'DELETE_PRINT_JOB',
      module: 'printing',
      entityId: job._id,
      details: { EPC: job.EPC, status: job.status },
    });
    res.json({ success: true, message: 'Print job deleted' });
  } catch (error) {
    next(error);
  }
};
