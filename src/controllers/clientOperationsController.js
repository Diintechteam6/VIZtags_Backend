const Client = require('../models/Client');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const InventoryTransaction = require('../models/InventoryTransaction');
const ScanSession = require('../models/ScanSession');
const PrintJob = require('../models/PrintJob');
const Location = require('../models/Location');
const Notification = require('../models/Notification');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { logAudit } = require('../utils/auditLogger');

// GET /api/v1/client/dashboard
exports.getClientDashboard = async (req, res, next) => {
  try {
    const [products, activeTags, recentTransactions, recentScans, unreadNotifications] =
      await Promise.all([
        Product.find({ clientId: req.clientId, status: 'active' }).lean(),
        RfidTag.find({ clientId: req.clientId, status: 'active' }).select('productId').lean(),
        InventoryTransaction.find({ clientId: req.clientId })
          .populate('productId', 'productName SKU')
          .populate('performedBy', 'name')
          .sort({ createdAt: -1 })
          .limit(10),
        ScanSession.find({ clientId: req.clientId })
          .populate('readerId', 'readerName')
          .sort({ createdAt: -1 })
          .limit(5),
        Notification.countDocuments({ clientId: req.clientId, isRead: false }),
      ]);

    const taggedProductIds = new Set(
      activeTags.filter((t) => t.productId).map((t) => t.productId.toString())
    );
    const totalInventory = products.reduce((sum, p) => sum + p.totalQuantity, 0);
    const lowStockProducts = products.filter((p) => p.totalQuantity <= p.lowStockThreshold);

    res.json({
      success: true,
      stats: {
        totalProducts: products.length,
        totalInventory,
        taggedProducts: taggedProductIds.size,
        untaggedProducts: products.length - taggedProductIds.size,
        activeTagsCount: activeTags.length,
        lowStockCount: lowStockProducts.length,
        unreadNotifications,
      },
      lowStockProducts: lowStockProducts.slice(0, 8),
      recentTransactions,
      recentScans,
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
    const { title, message, recipient = 'admin' } = req.body;
    if (!title || !message) {
      return res.status(400).json({ success: false, message: 'Subject and problem description are required' });
    }

    const client = await Client.findById(req.clientId);
    let targetRole = recipient === 'superadmin' ? 'superadmin' : 'admin';
    let targetAdminId = client?.assignedAdminId || null;

    if (targetRole === 'admin' && !targetAdminId && client?.city) {
      const escapedCity = client.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const cityAdmin = await User.findOne({
        role: 'admin',
        status: 'active',
        city: new RegExp(`^${escapedCity}$`, 'i'),
      }).select('_id');
      if (cityAdmin) targetAdminId = cityAdmin._id;
    }

    if (targetRole === 'admin' && !targetAdminId) {
      targetRole = 'superadmin';
    }

    const doc = await Notification.create({
      clientId: req.clientId,
      userId: targetRole === 'admin' ? targetAdminId : null,
      type: 'support_request',
      targetRole,
      title: title.trim(),
      message: message.trim(),
      senderId: req.user._id,
      senderName: client?.businessName || req.user.name || 'Client',
      senderRole: 'client',
    });

    res.status(201).json({ success: true, request: doc });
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
