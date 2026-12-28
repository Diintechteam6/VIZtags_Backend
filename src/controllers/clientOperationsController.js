const Client = require('../models/Client');
const Category = require('../models/Category');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const InventoryTransaction = require('../models/InventoryTransaction');
const ScanSession = require('../models/ScanSession');
const PrintJob = require('../models/PrintJob');
const Location = require('../models/Location');
const Notification = require('../models/Notification');
const User = require('../models/User');
const Invoice = require('../models/Invoice');
const StoreOrder = require('../models/StoreOrder');
const StoreProduct = require('../models/StoreProduct');
const StoreCategory = require('../models/StoreCategory');
const { ensureStoreCatalogSeeded } = require('../utils/seedStoreCatalog');
const AuditLog = require('../models/AuditLog');
const { createNotification } = require('../utils/notificationHelper');
const { logAudit } = require('../utils/auditLogger');

// GET /api/v1/client/dashboard
exports.getClientDashboard = async (req, res, next) => {
  try {
    const [
      products,
      allTags,
      recentTransactions,
      recentScans,
      unreadNotifications,
      totalCategories,
      printJobsCount,
      recentInvoices,
      totalBillsCount,
      allInvoicesForRevenue,
      storeOrdersCount,
      scanSessionsCount,
    ] = await Promise.all([
      Product.find({ clientId: req.clientId, status: 'active' }).lean(),
      RfidTag.find({ clientId: req.clientId }).select('productId status').lean(),
      InventoryTransaction.find({ clientId: req.clientId })
        .populate('productId', 'productName SKU')
        .populate('performedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(10),
      ScanSession.find({ clientId: req.clientId })
        .populate('readerId', 'readerName')
        .sort({ createdAt: -1 })
        .limit(6),
      Notification.countDocuments({ clientId: req.clientId, isRead: false }),
      Category.countDocuments({ clientId: req.clientId, status: 'active' }),
      PrintJob.countDocuments({ clientId: req.clientId }),
      Invoice.find({ clientId: req.clientId }).sort({ createdAt: -1 }).limit(6).lean(),
      Invoice.countDocuments({ clientId: req.clientId }),
      Invoice.find({ clientId: req.clientId, status: 'completed' }).select('totalAmount').lean(),
      StoreOrder.countDocuments({ clientId: req.clientId }),
      ScanSession.countDocuments({ clientId: req.clientId }),
    ]);

    const activeTags = allTags.filter((t) => t.status === 'active');
    const issueTagsCount = allTags.filter((t) => t.status === 'damaged' || t.status === 'missing').length;
    const taggedProductIds = new Set(
      activeTags.filter((t) => t.productId).map((t) => t.productId.toString())
    );
    const totalInventory = products.reduce((sum, p) => sum + p.totalQuantity, 0);
    const lowStockProducts = products.filter((p) => p.totalQuantity <= p.lowStockThreshold);
    const totalSalesRevenue = allInvoicesForRevenue.reduce((sum, inv) => sum + (inv.totalAmount || 0), 0);

    res.json({
      success: true,
      stats: {
        totalProducts: products.length,
        totalInventory,
        taggedProducts: taggedProductIds.size,
        untaggedProducts: products.length - taggedProductIds.size,
        activeTagsCount: activeTags.length,
        totalTagsCount: allTags.length,
        issueTagsCount,
        lowStockCount: lowStockProducts.length,
        unreadNotifications,
        totalCategories,
        printJobsCount,
        totalBillsCount,
        totalSalesRevenue,
        storeOrdersCount,
        scanSessionsCount,
      },
      lowStockProducts: lowStockProducts.slice(0, 8),
      recentTransactions,
      recentScans,
      recentInvoices,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/client/settings
exports.getBusinessSettings = async (req, res, next) => {
  try {
    const client = await Client.findById(req.clientId);
    if (!client) return res.status(404).json({ success: false, message: 'Client not found' });
    res.json({ success: true, client });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/client/settings
exports.updateBusinessSettings = async (req, res, next) => {
  try {
    const client = await Client.findById(req.clientId);
    if (!client) return res.status(404).json({ success: false, message: 'Client not found' });

    const allowed = ['businessName', 'ownerName', 'phone', 'address', 'businessType', 'multiLocationEnabled', 'settings'];
    allowed.forEach((field) => {
      if (req.body[field] !== undefined) client[field] = req.body[field];
    });
    await client.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'UPDATE_BUSINESS_SETTINGS',
      module: 'settings',
      entityId: client._id,
      details: req.body,
    });

    res.json({ success: true, client });
  } catch (error) {
    next(error);
  }
};

// Locations CRUD
exports.getLocations = async (req, res, next) => {
  try {
    const locations = await Location.find({ clientId: req.clientId }).sort({ locationName: 1 });
    res.json({ success: true, locations });
  } catch (error) {
    next(error);
  }
};

exports.createLocation = async (req, res, next) => {
  try {
    const { locationName, address, locationType } = req.body;
    if (!locationName) return res.status(400).json({ success: false, message: 'locationName is required' });
    const location = await Location.create({
      clientId: req.clientId,
      locationName,
      address,
      locationType,
    });
    res.status(201).json({ success: true, location });
  } catch (error) {
    next(error);
  }
};

exports.updateLocation = async (req, res, next) => {
  try {
    const location = await Location.findOneAndUpdate(
      { _id: req.params.id, clientId: req.clientId },
      req.body,
      { new: true }
    );
    if (!location) return res.status(404).json({ success: false, message: 'Location not found' });
    res.json({ success: true, location });
  } catch (error) {
    next(error);
  }
};

exports.deleteLocation = async (req, res, next) => {
  try {
    const location = await Location.findOneAndDelete({ _id: req.params.id, clientId: req.clientId });
    if (!location) return res.status(404).json({ success: false, message: 'Location not found' });
    res.json({ success: true, message: 'Location deleted' });
  } catch (error) {
    next(error);
  }
};

// Reports
exports.getReportsSummary = async (req, res, next) => {
  try {
    const [products, tags, transactions, printJobs, scanSessions] = await Promise.all([
      Product.find({ clientId: req.clientId, status: 'active' }).populate('categoryId', 'categoryName').lean(),
      RfidTag.find({ clientId: req.clientId }).populate('productId', 'productName SKU').lean(),
      InventoryTransaction.find({ clientId: req.clientId })
        .populate('productId', 'productName SKU')
        .populate('performedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      PrintJob.find({ clientId: req.clientId }).sort({ createdAt: -1 }).limit(50).lean(),
      ScanSession.find({ clientId: req.clientId }).populate('readerId', 'readerName').sort({ createdAt: -1 }).limit(50).lean(),
    ]);

    res.json({
      success: true,
      report: {
        products,
        tags,
        transactions,
        printJobs,
        scanSessions,
      },
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/reports/export?type=products|inventory|tags|movements
exports.exportReportCsv = async (req, res, next) => {
  try {
    const type = req.query.type || 'products';
    let rows = [];
    let headers = [];

    if (type === 'products' || type === 'inventory') {
      const products = await Product.find({ clientId: req.clientId, status: 'active' })
        .populate('categoryId', 'categoryName')
        .lean();
      headers = ['Product Name', 'SKU', 'Category', 'Quantity', 'Low Stock Threshold', 'Selling Price', 'Status'];
      rows = products.map((p) => [
        `"${(p.productName || '').replace(/"/g, '""')}"`,
        `"${p.SKU}"`,
        `"${p.categoryId?.categoryName || 'Uncategorized'}"`,
        p.totalQuantity,
        p.lowStockThreshold,
        p.sellingPrice || 0,
        p.status,
      ]);
    } else if (type === 'tags') {
      const tags = await RfidTag.find({ clientId: req.clientId })
        .populate('productId', 'productName SKU')
        .lean();
      headers = ['EPC', 'Tag Type', 'Status', 'Product Name', 'SKU', 'Assigned At'];
      rows = tags.map((t) => [
        t.EPC,
        t.tagType,
        t.status,
        `"${(t.productId?.productName || 'Unassigned').replace(/"/g, '""')}"`,
        `"${t.productId?.SKU || ''}"`,
        t.assignedAt ? new Date(t.assignedAt).toISOString() : '',
      ]);
    } else if (type === 'movements') {
      const txns = await InventoryTransaction.find({ clientId: req.clientId })
        .populate('productId', 'productName SKU')
        .populate('performedBy', 'name')
        .sort({ createdAt: -1 })
        .lean();
      headers = ['Date', 'Product', 'SKU', 'Type', 'Quantity', 'Previous', 'New', 'Reference', 'Performed By'];
      rows = txns.map((tx) => [
        new Date(tx.createdAt).toISOString(),
        `"${(tx.productId?.productName || '').replace(/"/g, '""')}"`,
        `"${tx.productId?.SKU || ''}"`,
        tx.transactionType,
        tx.quantity,
        tx.previousQuantity,
        tx.newQuantity,
        `"${(tx.reference || '').replace(/"/g, '""')}"`,
        `"${tx.performedBy?.name || ''}"`,
      ]);
    }

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="viztags-${type}-report.csv"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
};

// Notifications
exports.getNotifications = async (req, res, next) => {
  try {
    const [notifications, sentRequests] = await Promise.all([
      Notification.find({
        clientId: req.clientId,
        $or: [{ targetRole: 'client' }, { targetRole: { $exists: false } }],
      })
        .sort({ createdAt: -1 })
        .limit(50),
      Notification.find({
        clientId: req.clientId,
        type: 'support_request',
        senderId: req.user._id,
      })
        .sort({ createdAt: -1 })
        .limit(20),
    ]);
    res.json({ success: true, notifications, sentRequests });
  } catch (error) {
    next(error);
  }
};

exports.sendSupportRequest = async (req, res, next) => {
  try {
    const { title, message, category = '', recipient = 'both' } = req.body;
    if (!title || !message) {
      return res.status(400).json({ success: false, message: 'Subject and problem description are required' });
    }

    const client = await Client.findById(req.clientId);
    let targetAdminId = client?.assignedAdminId || null;

    if (!targetAdminId && client?.city) {
      const escapedCity = client.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const cityAdmin = await User.findOne({
        role: 'admin',
        status: 'active',
        city: new RegExp(`^${escapedCity}$`, 'i'),
      }).select('_id');
      if (cityAdmin) targetAdminId = cityAdmin._id;
    }

    const ticketId = `TKT-${Date.now().toString().slice(-6)}`;
    const cleanTitle = title.trim();
    const ticketTitle = `[${ticketId}] ${category ? `${category.trim()} — ` : ''}${cleanTitle}`;
    const senderName = client?.businessName || req.user.name || 'Client';
    const initialHistory = [
      {
        status: 'submitted',
        title: 'Complaint Submitted',
        note: 'Ticket raised to support team',
        timestamp: new Date(),
        updatedByName: senderName,
      },
    ];

    const docs = [];
    if (recipient === 'both' || recipient === 'superadmin' || (recipient === 'admin' && !targetAdminId)) {
      docs.push(
        await Notification.create({
          clientId: req.clientId,
          userId: null,
          type: 'support_request',
          targetRole: 'superadmin',
          title: ticketTitle,
          message: message.trim(),
          senderId: req.user._id,
          senderName,
          senderRole: 'client',
          ticketId,
          ticketStatus: 'submitted',
          ticketHistory: initialHistory,
        })
      );
    }

    if ((recipient === 'both' || recipient === 'admin') && targetAdminId) {
      docs.push(
        await Notification.create({
          clientId: req.clientId,
          userId: targetAdminId,
          type: 'support_request',
          targetRole: 'admin',
          title: ticketTitle,
          message: message.trim(),
          senderId: req.user._id,
          senderName,
          senderRole: 'client',
          ticketId,
          ticketStatus: 'submitted',
          ticketHistory: initialHistory,
        })
      );
    }

    res.status(201).json({ success: true, ticketId, request: docs[0] });
  } catch (error) {
    next(error);
  }
};

exports.markNotificationRead = async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, clientId: req.clientId },
      { isRead: true },
      { new: true }
    );
    if (!notification) return res.status(404).json({ success: false, message: 'Notification not found' });
    res.json({ success: true, notification });
  } catch (error) {
    next(error);
  }
};

exports.markAllNotificationsRead = async (req, res, next) => {
  try {
    await Notification.updateMany({ clientId: req.clientId, isRead: false }, { isRead: true });
    res.json({ success: true, message: 'All notifications marked as read' });
  } catch (error) {
    next(error);
  }
};

// Audit Logs (tenant-scoped)
exports.getClientAuditLogs = async (req, res, next) => {
  try {
    const logs = await AuditLog.find({ clientId: req.clientId })
      .populate('userId', 'name email role')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({ success: true, logs });
  } catch (error) {
    next(error);
  }
};

// Checkout & Billing
exports.lookupCustomer = async (req, res, next) => {
  try {
    const rawPhone = String(req.query.phone || '').trim();
    const digits = rawPhone.replace(/\D/g, '');

    if (digits.length < 10) {
      return res.json({ success: true, found: false, customer: null, visits: [] });
    }

    const tail = digits.slice(-10);
    const escapedTail = tail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const invoices = await Invoice.find({
      clientId: req.clientId,
      customerPhone: new RegExp(`${escapedTail}$`, 'i'),
    })
      .sort({ createdAt: -1 })
      .lean();

    if (invoices.length === 0) {
      return res.json({ success: true, found: false, customer: null, visits: [] });
    }

    const completedInvoices = invoices.filter((inv) => inv.status === 'completed');
    const totalSpent = completedInvoices.reduce((s, inv) => s + Number(inv.grandTotal ?? inv.totalAmount ?? 0), 0);
    const totalDiscountGiven = completedInvoices.reduce((s, inv) => s + Number(inv.discount || 0), 0);
    const latest = invoices[0];

    const visits = invoices.map((inv) => {
      const d = new Date(inv.createdAt);
      return {
        _id: inv._id,
        invoiceNumber: inv.invoiceNumber,
        createdAt: inv.createdAt,
        year: d.getFullYear(),
        month: d.toLocaleString('en-IN', { month: 'short' }),
        dayName: d.toLocaleString('en-IN', { weekday: 'short' }),
        items: (inv.items || []).map((it) => ({
          productName: it.productName,
          quantity: it.quantity,
          totalPrice: it.totalPrice,
        })),
        subtotal: inv.subtotal || 0,
        discount: inv.discount || 0,
        gstAmount: inv.gstAmount || 0,
        totalAmount: inv.grandTotal ?? inv.totalAmount ?? 0,
        paymentMethod: inv.paymentMethod || 'Cash',
        status: inv.status,
      };
    });

    res.json({
      success: true,
      found: true,
      customer: {
        name: latest.customerName || rawName || 'Walk-in Customer',
        phone: latest.customerPhone || rawPhone,
        totalVisits: invoices.length,
        totalSpent,
        totalDiscountGiven,
        lastVisitAt: invoices[0].createdAt,
        firstVisitAt: invoices[invoices.length - 1].createdAt,
      },
      visits,
    });
  } catch (error) {
    next(error);
  }
};

exports.getInvoices = async (req, res, next) => {
  try {
    const invoices = await Invoice.find({ clientId: req.clientId })
      .populate('billedBy', 'name')
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ success: true, invoices });
  } catch (error) {
    next(error);
  }
};

exports.createCheckoutInvoice = async (req, res, next) => {
  try {
    const {
      items = [],
      scannedEpcs = [],
      customerName = 'Walk-in Customer',
      customerPhone = '',
      paymentMethod = 'Cash',
      discount = 0,
      gstPercent = 0,
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Add at least 1 product to bill' });
    }

    const preparedItems = [];
    const productDocs = [];

    for (const item of items) {
      const qty = Number(item.quantity);
      if (!item.productId || !qty || qty <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid product or quantity in cart' });
      }
      const prod = await Product.findOne({ _id: item.productId, clientId: req.clientId, status: 'active' });
      if (!prod) {
        return res.status(404).json({ success: false, message: 'Product not found for this store' });
      }
      if (prod.totalQuantity < qty) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for "${prod.productName}". Available: ${prod.totalQuantity}`,
        });
      }
      const unitPrice = Number(prod.sellingPrice || 0);
      preparedItems.push({
        productId: prod._id,
        productName: prod.productName,
        SKU: prod.SKU,
        quantity: qty,
        unitPrice,
        lineTotal: unitPrice * qty,
      });
      productDocs.push({ prod, qty });
    }

    const subtotal = preparedItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const cleanDiscount = Math.max(0, Math.min(Number(discount) || 0, subtotal));
    const taxable = Math.max(0, subtotal - cleanDiscount);
    const cleanGstPct = Math.max(0, Number(gstPercent) || 0);
    const gstAmount = Number(((taxable * cleanGstPct) / 100).toFixed(2));
    const grandTotal = Number((taxable + gstAmount).toFixed(2));

    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randPart = Math.floor(1000 + Math.random() * 9000);
    const invoiceNumber = `INV-${datePart}-${randPart}`;

    for (const { prod, qty } of productDocs) {
      const prevQty = prod.totalQuantity;
      const newQty = prevQty - qty;
      prod.totalQuantity = newQty;
      prod.soldQuantity = (prod.soldQuantity || 0) + qty;
      await prod.save();

      await InventoryTransaction.create({
        clientId: req.clientId,
        productId: prod._id,
        locationId: prod.locationId,
        transactionType: 'sale',
        quantity: qty,
        previousQuantity: prevQty,
        newQuantity: newQty,
        reference: invoiceNumber,
        epcs: Array.isArray(scannedEpcs) ? scannedEpcs.map((e) => String(e).trim().toUpperCase()).filter(Boolean) : [],
        performedBy: req.user._id,
        remarks: `Checkout Sale (${customerName || 'Walk-in Customer'})`,
      });

      if (newQty <= prod.lowStockThreshold) {
        await createNotification({
          clientId: req.clientId,
          type: 'low_stock',
          title: 'Low Stock Alert',
          message: `${prod.productName} (${prod.SKU}) stock is ${newQty} (threshold: ${prod.lowStockThreshold})`,
          entityId: prod._id,
        });
      }
    }

    const cleanEpcs = Array.isArray(scannedEpcs)
      ? [...new Set(scannedEpcs.map((e) => String(e).trim().toUpperCase()).filter(Boolean))]
      : [];

    if (cleanEpcs.length > 0) {
      const alreadyRetired = await RfidTag.find({
        clientId: req.clientId,
        EPC: { $in: cleanEpcs },
        status: { $ne: 'active' },
      }).select('EPC status');
      if (alreadyRetired.length > 0) {
        return res.status(409).json({
          success: false,
          message: `Duplicate or inactive RFID tag(s) cannot be billed: ${alreadyRetired.map((t) => t.EPC).join(', ')}`,
        });
      }
    }

    const invoice = await Invoice.create({
      clientId: req.clientId,
      invoiceNumber,
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      paymentMethod,
      items: preparedItems,
      scannedEpcs: cleanEpcs,
      subtotal,
      discount: cleanDiscount,
      gstPercent: cleanGstPct,
      gstAmount,
      grandTotal,
      billedBy: req.user._id,
    });

    if (cleanEpcs.length > 0) {
      await RfidTag.updateMany(
        { clientId: req.clientId, EPC: { $in: cleanEpcs }, status: 'active' },
        {
          $set: { status: 'retired' },
          $push: {
            history: {
              action: 'SOLD_IN_CHECKOUT',
              notes: `Billed in ${invoiceNumber}`,
              performedBy: req.user._id,
            },
          },
        }
      );
    }

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'CHECKOUT_INVOICE',
      module: 'checkout',
      entityId: invoice._id,
      details: { invoiceNumber, itemCount: preparedItems.length, grandTotal },
    });

    const populated = await Invoice.findById(invoice._id).populate('billedBy', 'name');
    res.status(201).json({ success: true, invoice: populated });
  } catch (error) {
    next(error);
  }
};

exports.returnInvoice = async (req, res, next) => {
  try {
    const { type = 'returned', condition = 'good', notes = '' } = req.body;
    const invoice = await Invoice.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found' });
    }
    if (invoice.status !== 'completed') {
      return res.status(400).json({ success: false, message: `Invoice is already marked as ${invoice.status}` });
    }

    for (const item of invoice.items) {
      const prod = await Product.findOne({ _id: item.productId, clientId: req.clientId });
      if (!prod) continue;
      const prevQty = prod.totalQuantity;
      prod.returnedQuantity = (prod.returnedQuantity || 0) + item.quantity;
      if (condition === 'damaged') {
        prod.damagedQuantity = (prod.damagedQuantity || 0) + item.quantity;
      } else {
        prod.totalQuantity = prevQty + item.quantity;
      }
      await prod.save();

      await InventoryTransaction.create({
        clientId: req.clientId,
        productId: prod._id,
        locationId: prod.locationId,
        transactionType: type === 'exchanged' ? 'exchange' : 'return',
        quantity: item.quantity,
        previousQuantity: prevQty,
        newQuantity: prod.totalQuantity,
        reference: invoice.invoiceNumber,
        epcs: invoice.scannedEpcs || [],
        performedBy: req.user._id,
        remarks: notes || `Invoice ${type} (${condition})`,
      });
    }

    if (Array.isArray(invoice.scannedEpcs) && invoice.scannedEpcs.length > 0) {
      await RfidTag.updateMany(
        { clientId: req.clientId, EPC: { $in: invoice.scannedEpcs }, status: 'retired' },
        {
          $set: { status: condition === 'damaged' ? 'damaged' : 'active' },
          $push: {
            history: {
              action: type === 'exchanged' ? 'EXCHANGE_RETURNED' : 'INVOICE_RETURNED',
              notes: `Returned from ${invoice.invoiceNumber} (${condition})`,
              performedBy: req.user._id,
            },
          },
        }
      );
    }

    invoice.status = type === 'exchanged' ? 'exchanged' : 'returned';
    invoice.returnNotes = notes;
    await invoice.save();

    res.json({ success: true, invoice });
  } catch (error) {
    next(error);
  }
};

exports.deleteNotification = async (req, res, next) => {
  try {
    const deleted = await Notification.findOneAndDelete({ _id: req.params.id, clientId: req.clientId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }
    res.json({ success: true, message: 'Notification deleted' });
  } catch (error) {
    next(error);
  }
};

// VizTags Store Products & Orders (COD)
exports.getStoreProducts = async (req, res, next) => {
  try {
    await ensureStoreCatalogSeeded();
    const [products, categories] = await Promise.all([
      StoreProduct.find({ isActive: true }).sort({ category: 1, createdAt: 1 }).lean(),
      StoreCategory.find({ isActive: true }).sort({ createdAt: 1 }).lean(),
    ]);
    res.json({ success: true, products, categories });
  } catch (error) {
    next(error);
  }
};

// VizTags Store Orders (COD -> Super Admin Notification)
exports.getStoreOrders = async (req, res, next) => {
  try {
    const orders = await StoreOrder.find({ clientId: req.clientId })
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ success: true, orders });
  } catch (error) {
    next(error);
  }
};

exports.createStoreOrder = async (req, res, next) => {
  try {
    const {
      items = [],
      deliveryAddress = '',
      phone = '',
      notes = '',
      gstPercent = 18,
      paymentMethod = 'COD',
      paymentDetails = null,
    } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Please add at least one item to your order' });
    }

    const client = await Client.findById(req.clientId);
    const finalAddress = (deliveryAddress || client?.address || client?.city || '').trim();
    const finalPhone = (phone || client?.phone || '').trim();
    if (!finalAddress) {
      return res.status(400).json({ success: false, message: 'Delivery address is required' });
    }

    const cleanItems = items.map((it) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
      return {
        itemId: String(it.itemId || it.id || ''),
        name: String(it.name || 'Item').trim(),
        category: String(it.category || 'Supplies').trim(),
        unitLabel: String(it.unitLabel || '').trim(),
        unitPrice,
        quantity: qty,
        subtotal: qty * unitPrice,
      };
    });

    const subtotal = cleanItems.reduce((sum, it) => sum + it.subtotal, 0);
    const cleanGst = Math.min(28, Math.max(0, Number.isFinite(Number(gstPercent)) ? Number(gstPercent) : 18));
    const gstAmount = Number(((subtotal * cleanGst) / 100).toFixed(2));
    const totalAmount = Number((subtotal + gstAmount).toFixed(2));
    const allowedMethods = ['COD', 'UPI', 'Net Banking'];
    const finalPaymentMethod = allowedMethods.includes(paymentMethod) ? paymentMethod : 'COD';
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;

    const now = new Date();
    const estimatedDelivery = new Date(now.getTime() + 4 * 24 * 60 * 60 * 1000);

    const order = await StoreOrder.create({
      orderNumber,
      clientId: req.clientId,
      orderedBy: req.user._id,
      businessName: client?.businessName || req.user.name || 'Client',
      phone: finalPhone,
      deliveryAddress: finalAddress,
      notes: String(notes || '').trim(),
      items: cleanItems,
      subtotal,
      gstPercent: cleanGst,
      gstAmount,
      totalAmount,
      paymentMethod: finalPaymentMethod,
      paymentDetails: finalPaymentMethod === 'COD' ? null : paymentDetails,
      status: 'pending',
      estimatedDelivery,
      trackingHistory: [
        {
          status: 'pending',
          title: 'Order Placed',
          note: `Placed via ${finalPaymentMethod} • Expected delivery in 3–5 business days`,
          timestamp: now,
          updatedByName: client?.businessName || req.user.name || 'Client',
        },
      ],
    });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'CREATE_STORE_ORDER',
      module: 'store',
      entityId: order._id,
      details: {
        orderNumber,
        subtotal,
        gstPercent: cleanGst,
        gstAmount,
        totalAmount,
        itemCount: cleanItems.length,
        paymentMethod: finalPaymentMethod,
      },
    });

    res.status(201).json({ success: true, order });
  } catch (error) {
    next(error);
  }
};
