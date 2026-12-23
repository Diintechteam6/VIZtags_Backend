const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const ScanSession = require('../models/ScanSession');
const ScanRecord = require('../models/ScanRecord');
const InventoryTransaction = require('../models/InventoryTransaction');
const { logAudit } = require('../utils/auditLogger');
const { createNotification } = require('../utils/notificationHelper');

// Helper for controlled stock updates
async function applyStockChange({
  clientId,
  productId,
  userId,
  transactionType,
  quantityDelta,
  reference = '',
  remarks = '',
  locationId = null,
}) {
  const product = await Product.findOne({ _id: productId, clientId });
  if (!product) {
    const err = new Error('Product not found for this client');
    err.statusCode = 404;
    throw err;
  }

  const previousQuantity = product.totalQuantity;
  const newQuantity = previousQuantity + quantityDelta;
  if (newQuantity < 0) {
    const err = new Error(`Insufficient stock for "${product.productName}". Available: ${previousQuantity}`);
    err.statusCode = 400;
    throw err;
  }

  product.totalQuantity = newQuantity;
  await product.save();

  const transaction = await InventoryTransaction.create({
    clientId,
    productId: product._id,
    locationId: locationId || product.locationId,
    transactionType,
    quantity: Math.abs(quantityDelta),
    previousQuantity,
    newQuantity,
    reference,
    performedBy: userId,
    remarks,
  });

  if (newQuantity <= product.lowStockThreshold) {
    await createNotification({
      clientId,
      type: 'low_stock',
      title: 'Low Stock Alert',
      message: `${product.productName} (${product.SKU}) stock is ${newQuantity} (threshold: ${product.lowStockThreshold})`,
      entityId: product._id,
    });
  }

  return { product, transaction };
}

// GET /api/v1/inventory
exports.getInventorySummary = async (req, res, next) => {
  try {
    const products = await Product.find({ clientId: req.clientId, status: 'active' })
      .populate('categoryId', 'categoryName')
      .populate('locationId', 'locationName')
      .sort({ productName: 1 });

    const totalUnits = products.reduce((sum, p) => sum + p.totalQuantity, 0);
    const lowStockProducts = products.filter((p) => p.totalQuantity <= p.lowStockThreshold);
    const totalValuation = products.reduce((sum, p) => sum + p.totalQuantity * (p.sellingPrice || 0), 0);

    res.json({
      success: true,
      summary: {
        totalProducts: products.length,
        totalUnits,
        lowStockCount: lowStockProducts.length,
        totalValuation,
      },
      products,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/inventory/stock-in
exports.stockIn = async (req, res, next) => {
  try {
    const { productId, quantity, reference, remarks, locationId } = req.body;
    const qty = Number(quantity);
    if (!productId || !qty || qty <= 0) {
      return res.status(400).json({ success: false, message: 'Valid productId and positive quantity are required' });
    }

    const { product, transaction } = await applyStockChange({
      clientId: req.clientId,
      productId,
      userId: req.user._id,
      transactionType: 'stock_in',
      quantityDelta: qty,
      reference,
      remarks,
      locationId,
    });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'STOCK_IN',
      module: 'inventory',
      entityId: product._id,
      details: { SKU: product.SKU, quantity: qty, newQuantity: product.totalQuantity },
    });

    res.status(201).json({ success: true, product, transaction });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/inventory/stock-out
exports.stockOut = async (req, res, next) => {
  try {
    const { productId, quantity, reference, remarks, locationId } = req.body;
    const qty = Number(quantity);
    if (!productId || !qty || qty <= 0) {
      return res.status(400).json({ success: false, message: 'Valid productId and positive quantity are required' });
    }

    const { product, transaction } = await applyStockChange({
      clientId: req.clientId,
      productId,
      userId: req.user._id,
      transactionType: 'stock_out',
      quantityDelta: -qty,
      reference,
      remarks,
      locationId,
    });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'STOCK_OUT',
      module: 'inventory',
      entityId: product._id,
      details: { SKU: product.SKU, quantity: qty, newQuantity: product.totalQuantity },
    });

    res.status(201).json({ success: true, product, transaction });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/inventory/adjustment
exports.adjustStock = async (req, res, next) => {
  try {
    const { productId, newQuantity, reference, remarks } = req.body;
    const targetQty = Number(newQuantity);
    if (!productId || targetQty < 0 || Number.isNaN(targetQty)) {
      return res.status(400).json({ success: false, message: 'Valid productId and non-negative newQuantity are required' });
    }

    const existing = await Product.findOne({ _id: productId, clientId: req.clientId });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const delta = targetQty - existing.totalQuantity;
    const { product, transaction } = await applyStockChange({
      clientId: req.clientId,
      productId,
      userId: req.user._id,
      transactionType: 'adjustment',
      quantityDelta: delta,
      reference,
      remarks: remarks || 'Manual stock adjustment',
    });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'STOCK_ADJUSTMENT',
      module: 'inventory',
      entityId: product._id,
      details: { SKU: product.SKU, previousQuantity: existing.totalQuantity, newQuantity: targetQty },
    });

    res.status(201).json({ success: true, product, transaction });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/inventory/verification
// Compares expected inventory against a ScanSession's scanned RFID tags
exports.verifyInventory = async (req, res, next) => {
  try {
    const { scanSessionId, confirmAdjustments = false } = req.body;
    if (!scanSessionId) {
      return res.status(400).json({ success: false, message: 'scanSessionId is required' });
    }

    const session = await ScanSession.findOne({ _id: scanSessionId, clientId: req.clientId });
    if (!session) {
      return res.status(404).json({ success: false, message: 'Scan session not found' });
    }

    const [products, activeTags, scanRecords] = await Promise.all([
      Product.find({ clientId: req.clientId, status: 'active' }).lean(),
      RfidTag.find({ clientId: req.clientId, status: 'active' }).lean(),
      ScanRecord.find({ sessionId: session._id }).lean(),
    ]);

    const scannedEpcSet = new Set(scanRecords.map((r) => r.EPC));
    const scannedByProduct = {};
    scanRecords.forEach((r) => {
      if (r.productId) {
        const pid = r.productId.toString();
        scannedByProduct[pid] = (scannedByProduct[pid] || 0) + 1;
      }
    });

    const unknownTags = scanRecords.filter((r) => r.isUnknown);

    // Compare expected vs scanned per product
    const comparison = products.map((p) => {
      const pid = p._id.toString();
      const productTags = activeTags.filter((t) => t.productId && t.productId.toString() === pid);
      const scannedCount = scannedByProduct[pid] || 0;
      const expectedCount = p.totalQuantity;
      const discrepancy = scannedCount - expectedCount;

      return {
        productId: p._id,
        productName: p.productName,
        SKU: p.SKU,
        expectedQuantity: expectedCount,
        taggedCount: productTags.length,
        scannedQuantity: scannedCount,
        discrepancy,
        status:
          discrepancy === 0
            ? 'matched'
            : discrepancy < 0
            ? 'missing'
            : 'unexpected',
      };
    });

    const totalExpected = comparison.reduce((s, c) => s + c.expectedQuantity, 0);
    const totalScanned = comparison.reduce((s, c) => s + c.scannedQuantity, 0);
    const missingItems = comparison.filter((c) => c.discrepancy < 0);
    const unexpectedItems = comparison.filter((c) => c.discrepancy > 0);

    if (missingItems.length > 0 || unknownTags.length > 0) {
      await createNotification({
        clientId: req.clientId,
        type: 'discrepancy',
        title: 'Inventory Verification Discrepancy',
        message: `Verification for session ${session._id}: Expected ${totalExpected}, Scanned ${totalScanned}, Unknown tags: ${unknownTags.length}`,
        entityId: session._id,
      });
    }

    const appliedAdjustments = [];
    if (confirmAdjustments) {
      for (const item of comparison) {
        if (item.discrepancy !== 0) {
          const { transaction } = await applyStockChange({
            clientId: req.clientId,
            productId: item.productId,
            userId: req.user._id,
            transactionType: 'verification_adjustment',
            quantityDelta: item.discrepancy,
            reference: `VERIFY-${session._id}`,
            remarks: `Auto-adjusted from RFID verification (${item.expectedQuantity} -> ${item.scannedQuantity})`,
          });
          appliedAdjustments.push(transaction);
        }
      }
    }

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: confirmAdjustments ? 'CONFIRM_INVENTORY_VERIFICATION' : 'RUN_INVENTORY_VERIFICATION',
      module: 'inventory',
      entityId: session._id,
      details: { totalExpected, totalScanned, unknownCount: unknownTags.length, confirmAdjustments },
    });

    res.json({
      success: true,
      summary: {
        expectedTotal: totalExpected,
        scannedTotal: totalScanned,
        missingTotal: Math.max(0, totalExpected - totalScanned),
        unexpectedTotal: Math.max(0, totalScanned - totalExpected),
        unknownTagsCount: unknownTags.length,
      },
      comparison,
      missingItems,
      unexpectedItems,
      unknownTags,
      appliedAdjustments,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/inventory/history
exports.getInventoryHistory = async (req, res, next) => {
  try {
    const { productId, transactionType } = req.query;
    const filter = { clientId: req.clientId };
    if (productId) filter.productId = productId;
    if (transactionType) filter.transactionType = transactionType;

    const history = await InventoryTransaction.find(filter)
      .populate('productId', 'productName SKU')
      .populate('performedBy', 'name email')
      .populate('locationId', 'locationName')
      .sort({ createdAt: -1 })
      .limit(150);

    res.json({ success: true, history });
  } catch (error) {
    next(error);
  }
};
