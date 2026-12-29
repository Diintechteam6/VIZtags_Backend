const crypto = require('crypto');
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
    const soldTotal = products.reduce((sum, p) => sum + (p.soldQuantity || 0), 0);
    const returnedTotal = products.reduce((sum, p) => sum + (p.returnedQuantity || 0), 0);
    const damagedTotal = products.reduce((sum, p) => sum + (p.damagedQuantity || 0), 0);
    const missingTotal = products.reduce((sum, p) => sum + (p.missingQuantity || 0), 0);
    const lowStockProducts = products.filter((p) => p.totalQuantity <= p.lowStockThreshold);
    const totalValuation = products.reduce((sum, p) => sum + p.totalQuantity * (p.sellingPrice || 0), 0);

    res.json({
      success: true,
      summary: {
        totalProducts: products.length,
        totalUnits,
        soldTotal,
        returnedTotal,
        damagedTotal,
        missingTotal,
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
    const { productId, quantity, reference, remarks, locationId, epcs = [] } = req.body;
    const cleanEpcs = Array.isArray(epcs)
      ? [...new Set(epcs.map((e) => String(e).trim().toUpperCase()).filter(Boolean))]
      : [];

    let qty = Number(quantity);
    let acceptedEpcs = [];
    let skippedEpcs = [];

    if (cleanEpcs.length > 0) {
      for (const epc of cleanEpcs) {
        const existingTag = await RfidTag.findOne({ clientId: req.clientId, EPC: epc });
        if (existingTag && existingTag.status === 'active') {
          skippedEpcs.push(epc); // Duplicate EPC guard: already active in stock
          continue;
        }
        if (existingTag) {
          existingTag.productId = productId;
          existingTag.status = 'active';
          existingTag.assignedAt = new Date();
          existingTag.history.push({
            action: 'STOCK_IN_RFID',
            productId,
            performedBy: req.user._id,
            notes: remarks || 'Stock entry via RFID scan',
          });
          await existingTag.save();
        } else {
          await RfidTag.create({
            clientId: req.clientId,
            productId,
            EPC: epc,
            tagType: 'Passive UHF',
            status: 'active',
            assignedAt: new Date(),
            history: [
              {
                action: 'STOCK_IN_RFID',
                productId,
                performedBy: req.user._id,
                notes: remarks || 'Created & assigned during stock-in',
              },
            ],
          });
        }
        acceptedEpcs.push(epc);
      }
      if (acceptedEpcs.length === 0) {
        return res.status(409).json({
          success: false,
          message: `All scanned RFID tag(s) are already active in stock (duplicate scan prevented): ${skippedEpcs.join(', ')}`,
        });
      }
      qty = acceptedEpcs.length;
    }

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
      remarks: acceptedEpcs.length > 0 ? `${remarks ? remarks + ' | ' : ''}EPCs: ${acceptedEpcs.join(', ')}` : remarks,
      locationId,
    });

    if (acceptedEpcs.length > 0) {
      transaction.epcs = acceptedEpcs;
      await transaction.save();
    } else {
      // Auto-generate unique Active RFID tags for newly added stock units
      const generatedEpcs = [];
      for (let i = 0; i < qty; i += 1) {
        const epc = 'E280' + crypto.randomBytes(10).toString('hex').toUpperCase();
        await RfidTag.create({
          clientId: req.clientId,
          productId,
          EPC: epc,
          tagType: 'Passive UHF',
          status: 'active',
          assignedAt: new Date(),
          history: [
            {
              action: 'STOCK_IN_AUTO_GENERATED',
              productId,
              performedBy: req.user._id,
              notes: remarks || `Auto-generated on Stock In (+${qty})`,
            },
          ],
        });
        generatedEpcs.push(epc);
      }
      transaction.epcs = generatedEpcs;
      await transaction.save();
    }

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'STOCK_IN',
      module: 'inventory',
      entityId: product._id,
      details: { SKU: product.SKU, quantity: qty, newQuantity: product.totalQuantity, acceptedEpcs, skippedEpcs },
    });

    res.status(201).json({
      success: true,
      product,
      transaction,
      acceptedEpcs,
      skippedEpcs,
      generatedEpcs: transaction.epcs || [],
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/inventory/stock-out/scan
exports.validateStockOutScan = async (req, res, next) => {
  try {
    const { productId, epc = '', epcs = [] } = req.body;
    const rawList = [
      ...(Array.isArray(epcs) ? epcs : []),
      ...(epc ? String(epc).split(/[\s,]+/) : []),
    ];
    const cleanEpcs = [...new Set(rawList.map((e) => String(e).trim().toUpperCase()).filter(Boolean))];
    if (cleanEpcs.length === 0) {
      return res.status(400).json({ success: false, message: 'Please scan or enter at least one RFID EPC.' });
    }

    const tags = await RfidTag.find({ clientId: req.clientId, EPC: { $in: cleanEpcs } })
      .populate('productId', 'productName SKU');
    if (tags.length !== cleanEpcs.length) {
      const foundSet = new Set(tags.map((t) => t.EPC));
      const missing = cleanEpcs.filter((e) => !foundSet.has(e));
      return res.status(404).json({ success: false, message: `RFID Tag(s) not found: ${missing.join(', ')}` });
    }

    const nonActive = tags.filter((t) => t.status !== 'active');
    if (nonActive.length > 0) {
      return res.status(409).json({
        success: false,
        message: `Tag(s) already ${nonActive[0].status} and cannot be stocked out: ${nonActive.map((t) => t.EPC).join(', ')}`,
      });
    }

    if (productId) {
      const wrongProduct = tags.filter((t) => !t.productId || String(t.productId._id || t.productId) !== String(productId));
      if (wrongProduct.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Tag(s) do not belong to this product: ${wrongProduct.map((t) => t.EPC).join(', ')}`,
        });
      }
    }

    res.json({
      success: true,
      count: tags.length,
      epcs: tags.map((t) => t.EPC),
      tags,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/inventory/stock-out
exports.stockOut = async (req, res, next) => {
  try {
    const { productId, quantity, reference, remarks, locationId, epc = '', epcs = [] } = req.body;
    const rawList = [
      ...(Array.isArray(epcs) ? epcs : []),
      ...(epc ? String(epc).split(/[\s,]+/) : []),
    ];
    const cleanEpcs = [...new Set(rawList.map((e) => String(e).trim().toUpperCase()).filter(Boolean))];

    if (cleanEpcs.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'RFID EPC(s) are required for Stock Out. Please scan the tag(s) first.',
      });
    }

    if (quantity !== undefined && Number(quantity) > 0 && cleanEpcs.length !== Number(quantity)) {
      return res.status(400).json({
        success: false,
        message: `Please scan ${Number(quantity)} unique RFID tag(s) to match Quantity (${cleanEpcs.length}/${Number(quantity)} scanned).`,
      });
    }
    const tags = await RfidTag.find({ clientId: req.clientId, EPC: { $in: cleanEpcs } });
    if (tags.length !== cleanEpcs.length) {
      const foundSet = new Set(tags.map((t) => t.EPC));
      const missing = cleanEpcs.filter((e) => !foundSet.has(e));
      return res.status(404).json({ success: false, message: `RFID Tag(s) not found: ${missing.join(', ')}` });
    }
    const nonActive = tags.filter((t) => t.status !== 'active');
    if (nonActive.length > 0) {
      return res.status(409).json({
        success: false,
        message: `Tag(s) already ${nonActive[0].status} and cannot be stocked out again: ${nonActive.map((t) => t.EPC).join(', ')}`,
      });
    }
    const unlinked = tags.filter((t) => !t.productId);
    if (unlinked.length > 0) {
      return res.status(400).json({ success: false, message: `Unlinked RFID Tag(s): ${unlinked.map((t) => t.EPC).join(', ')}` });
    }
    if (productId) {
      const wrongProduct = tags.filter((t) => String(t.productId) !== String(productId));
      if (wrongProduct.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Tag(s) do not belong to this product: ${wrongProduct.map((t) => t.EPC).join(', ')}`,
        });
      }
    }

      const byProduct = new Map();
      tags.forEach((t) => {
        const pid = String(t.productId);
        if (!byProduct.has(pid)) byProduct.set(pid, []);
        byProduct.get(pid).push(t);
      });

      let lastResult = null;
      for (const [pid, prodTags] of byProduct.entries()) {
        const epcGroup = prodTags.map((t) => t.EPC);
        const { product, transaction } = await applyStockChange({
          clientId: req.clientId,
          productId: pid,
          userId: req.user._id,
          transactionType: 'stock_out',
          quantityDelta: -prodTags.length,
          reference,
          remarks: `${remarks ? remarks + ' | ' : ''}EPCs: ${epcGroup.join(', ')}`,
          locationId,
        });
        transaction.epcs = epcGroup;
        await transaction.save();

        await RfidTag.updateMany(
          { _id: { $in: prodTags.map((t) => t._id) } },
          {
            $set: { status: 'retired' },
            $push: {
              history: {
                action: 'STOCK_OUT_RFID',
                productId: pid,
                performedBy: req.user._id,
                notes: remarks || 'Removed via Stock Out RFID scan',
              },
            },
          }
        );
        lastResult = { product, transaction };
      }

      return res.status(201).json({ success: true, ...lastResult, processedCount: cleanEpcs.length });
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
    const { scanSessionId, confirmAdjustments = false, scope = 'scanned' } = req.body;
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
    const scannedProductIds = new Set(Object.keys(scannedByProduct));
    const targetProducts =
      scope === 'scanned' && scannedProductIds.size > 0
        ? products.filter((p) => scannedProductIds.has(p._id.toString()))
        : products;

    // Compare expected vs scanned per product
    const comparison = targetProducts.map((p) => {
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

          if (item.discrepancy < 0) {
            const missingCount = Math.abs(item.discrepancy);
            const unscannedTags = await RfidTag.find({
              clientId: req.clientId,
              productId: item.productId,
              status: 'active',
              EPC: { $nin: Array.from(scannedEpcSet) },
            }).limit(missingCount);

            for (const tag of unscannedTags) {
              tag.status = 'missing';
              tag.history.push({
                action: 'marked_missing',
                productId: item.productId,
                performedBy: req.user._id,
                notes: `Marked missing during RFID verification (${session._id})`,
              });
              await tag.save();
            }
          }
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

// POST /api/v1/inventory/return
exports.returnOrExchangeStock = async (req, res, next) => {
  try {
    const { productId, quantity = 1, condition = 'good', type = 'return', epc = '', epcs = [], reference = '', remarks = '' } = req.body;
    const rawList = [
      ...(Array.isArray(epcs) ? epcs : []),
      ...(epc ? String(epc).split(/[\s,]+/) : []),
    ];
    const cleanEpcs = [...new Set(rawList.map((e) => String(e).trim().toUpperCase()).filter(Boolean))];

    if (cleanEpcs.length > 0) {
      const tags = await RfidTag.find({ clientId: req.clientId, EPC: { $in: cleanEpcs } });
      if (tags.length !== cleanEpcs.length) {
        const foundSet = new Set(tags.map((t) => t.EPC));
        const missing = cleanEpcs.filter((e) => !foundSet.has(e));
        return res.status(404).json({ success: false, message: `RFID Tag(s) not found: ${missing.join(', ')}` });
      }
      const alreadyActive = tags.filter((t) => t.status === 'active');
      if (alreadyActive.length > 0) {
        return res.status(409).json({
          success: false,
          message: `RFID Tag(s) already active in stock (duplicate return prevented): ${alreadyActive.map((t) => t.EPC).join(', ')}`,
        });
      }
      const unlinked = tags.filter((t) => !t.productId);
      if (unlinked.length > 0) {
        return res.status(400).json({ success: false, message: `Unlinked RFID Tag(s): ${unlinked.map((t) => t.EPC).join(', ')}` });
      }

      const byProduct = new Map();
      tags.forEach((t) => {
        const pid = String(t.productId);
        if (!byProduct.has(pid)) byProduct.set(pid, []);
        byProduct.get(pid).push(t);
      });

      let lastResult = null;
      for (const [pid, prodTags] of byProduct.entries()) {
        const prod = await Product.findOne({ _id: pid, clientId: req.clientId });
        if (!prod) continue;
        const qty = prodTags.length;
        const prevQty = prod.totalQuantity;
        prod.returnedQuantity = (prod.returnedQuantity || 0) + qty;
        if (condition === 'damaged') {
          prod.damagedQuantity = (prod.damagedQuantity || 0) + qty;
        } else {
          prod.totalQuantity = prevQty + qty;
        }
        await prod.save();

        const epcGroup = prodTags.map((t) => t.EPC);
        await RfidTag.updateMany(
          { _id: { $in: prodTags.map((t) => t._id) } },
          {
            $set: { status: condition === 'damaged' ? 'damaged' : 'active' },
            $push: {
              history: {
                action: type === 'exchange' ? 'EXCHANGE_RETURNED' : 'CUSTOMER_RETURNED',
                productId: pid,
                performedBy: req.user._id,
                notes: remarks || `Condition: ${condition}${reference ? ` | Ref: ${reference}` : ''}`,
              },
            },
          }
        );

        const transaction = await InventoryTransaction.create({
          clientId: req.clientId,
          productId: prod._id,
          locationId: prod.locationId,
          transactionType: type === 'exchange' ? 'exchange' : 'return',
          quantity: qty,
          previousQuantity: prevQty,
          newQuantity: prod.totalQuantity,
          reference,
          epcs: epcGroup,
          performedBy: req.user._id,
          remarks: remarks || `Customer ${type} (${condition})`,
        });
        lastResult = { product: prod, transaction };
      }

      return res.status(201).json({ success: true, ...lastResult, processedCount: cleanEpcs.length });
    }

    let targetProductId = productId;
    let qty = Number(quantity) || 1;

    if (!targetProductId || qty <= 0) {
      return res.status(400).json({ success: false, message: 'Valid product or RFID tag EPC is required' });
    }

    const prod = await Product.findOne({ _id: targetProductId, clientId: req.clientId });
    if (!prod) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const prevQty = prod.totalQuantity;
    prod.returnedQuantity = (prod.returnedQuantity || 0) + qty;
    if (condition === 'damaged') {
      prod.damagedQuantity = (prod.damagedQuantity || 0) + qty;
    } else {
      prod.totalQuantity = prevQty + qty;
    }
    await prod.save();

    const transaction = await InventoryTransaction.create({
      clientId: req.clientId,
      productId: prod._id,
      locationId: prod.locationId,
      transactionType: type === 'exchange' ? 'exchange' : 'return',
      quantity: qty,
      previousQuantity: prevQty,
      newQuantity: prod.totalQuantity,
      reference,
      epcs: cleanEpc ? [cleanEpc] : [],
      performedBy: req.user._id,
      remarks: remarks || `Customer ${type} (${condition})`,
    });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: type === 'exchange' ? 'EXCHANGE_STOCK' : 'RETURN_STOCK',
      module: 'inventory',
      entityId: prod._id,
      details: { SKU: prod.SKU, qty, condition, epc: cleanEpc },
    });

    res.status(201).json({ success: true, product: prod, transaction });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/inventory/mark-status
exports.markDamagedOrMissing = async (req, res, next) => {
  try {
    const { productId, quantity = 1, status, epc = '', remarks = '' } = req.body;
    if (!['damaged', 'missing'].includes(status)) {
      return res.status(400).json({ success: false, message: 'status must be damaged or missing' });
    }

    const cleanEpc = epc.trim().toUpperCase();
    let targetProductId = productId;
    let qty = Number(quantity) || 1;
    let deductFromAvailable = true;

    if (cleanEpc) {
      const tag = await RfidTag.findOne({ clientId: req.clientId, EPC: cleanEpc });
      if (!tag) {
        return res.status(404).json({ success: false, message: `RFID Tag ${cleanEpc} not found` });
      }
      if (tag.status === status) {
        return res.status(409).json({ success: false, message: `RFID Tag ${cleanEpc} is already marked as ${status}.` });
      }
      deductFromAvailable = tag.status === 'active';
      targetProductId = tag.productId || targetProductId;
      qty = 1;

      tag.status = status;
      tag.history.push({
        action: `MARKED_${status.toUpperCase()}`,
        productId: tag.productId,
        performedBy: req.user._id,
        notes: remarks || `Marked ${status}`,
      });
      await tag.save();
    }

    if (!targetProductId || qty <= 0) {
      return res.status(400).json({ success: false, message: 'Valid productId or linked RFID tag is required' });
    }

    const prod = await Product.findOne({ _id: targetProductId, clientId: req.clientId });
    if (!prod) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const prevQty = prod.totalQuantity;
    if (deductFromAvailable) {
      if (prevQty < qty) {
        return res.status(400).json({ success: false, message: `Insufficient available stock (${prevQty})` });
      }
      prod.totalQuantity = prevQty - qty;
    }
    if (status === 'damaged') prod.damagedQuantity = (prod.damagedQuantity || 0) + qty;
    if (status === 'missing') prod.missingQuantity = (prod.missingQuantity || 0) + qty;
    await prod.save();

    const transaction = await InventoryTransaction.create({
      clientId: req.clientId,
      productId: prod._id,
      locationId: prod.locationId,
      transactionType: status,
      quantity: qty,
      previousQuantity: prevQty,
      newQuantity: prod.totalQuantity,
      epcs: cleanEpc ? [cleanEpc] : [],
      performedBy: req.user._id,
      remarks: remarks || `Marked ${status}`,
    });

    res.status(201).json({ success: true, product: prod, transaction });
  } catch (error) {
    next(error);
  }
};
