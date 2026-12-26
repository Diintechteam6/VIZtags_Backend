const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Client = require('../models/Client');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const ScanSession = require('../models/ScanSession');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const StoreOrder = require('../models/StoreOrder');
const { logAudit } = require('../utils/auditLogger');
const { seedDemoDataForClient } = require('../utils/demoClientSeeder');

const getAdminClientIds = async (user) => {
  const assignedIds = (user.assignedClients || []).map((id) => id.toString());
  if (!user.city || !user.city.trim()) return assignedIds;
  const escapedCity = user.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cityClients = await Client.find({ city: new RegExp(`^${escapedCity}$`, 'i') }).select('_id');
  const merged = new Set([...assignedIds, ...cityClients.map((c) => c._id.toString())]);
  return Array.from(merged);
};

// GET /api/v1/admin/dashboard
exports.getDashboard = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);

    const [clients, totalProducts, totalTags, activeScans, recentActivity] = await Promise.all([
      Client.find({ _id: { $in: assignedIds } }).sort({ createdAt: -1 }),
      Product.countDocuments({ clientId: { $in: assignedIds }, status: 'active' }),
      RfidTag.countDocuments({ clientId: { $in: assignedIds }, status: 'active' }),
      ScanSession.countDocuments({ clientId: { $in: assignedIds }, status: 'active' }),
      AuditLog.find({ clientId: { $in: assignedIds } })
        .sort({ createdAt: -1 })
        .limit(15)
        .populate('userId', 'name email role')
        .populate('clientId', 'businessName'),
    ]);

    res.json({
      success: true,
      stats: {
        assignedClientsCount: clients.length,
        activeClientsCount: clients.filter((c) => c.status === 'active').length,
        totalProducts,
        totalTags,
        activeScans,
      },
      clients,
      recentActivity,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/admin/clients
exports.getAssignedClients = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);
    const clients = await Client.find({ _id: { $in: assignedIds } }).sort({ businessName: 1 });
    res.json({ success: true, clients });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/admin/clients/:id
exports.getClientDetails = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);
    if (!assignedIds.includes(req.params.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Client not assigned to you' });
    }

    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    const [productCount, tagCount, scanCount] = await Promise.all([
      Product.countDocuments({ clientId: client._id, status: 'active' }),
      RfidTag.countDocuments({ clientId: client._id, status: 'active' }),
      ScanSession.countDocuments({ clientId: client._id }),
    ]);

    res.json({
      success: true,
      client,
      summary: { productCount, tagCount, scanCount },
    });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/admin/clients/:id
exports.updateAssignedClient = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);
    if (!assignedIds.includes(req.params.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Client not assigned to you' });
    }

    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    const allowed = ['businessName', 'ownerName', 'email', 'phone', 'gstNumber', 'panNumber', 'logo', 'address', 'businessType', 'multiLocationEnabled', 'settings'];
    allowed.forEach((field) => {
      if (req.body[field] !== undefined) client[field] = req.body[field];
    });
    await client.save();

    await logAudit({
      clientId: client._id,
      userId: req.user._id,
      action: 'ADMIN_UPDATE_CLIENT',
      module: 'admin',
      entityId: client._id,
      details: req.body,
    });

    res.json({ success: true, client });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/admin/clients
exports.createCityClient = async (req, res, next) => {
  try {
    const {
      businessName,
      ownerName,
      email,
      phone = '',
      gstNumber = '',
      panNumber = '',
      logo = '',
      address = '',
      businessType = 'Retail & General Store',
      loginPassword,
    } = req.body;

    if (!businessName || !ownerName || !email || !loginPassword) {
      return res.status(400).json({
        success: false,
        message: 'businessName, ownerName, email, and loginPassword are required',
      });
    }

    const adminCity = (req.user.city || '').trim();
    const adminState = (req.user.state || '').trim();
    if (!adminCity) {
      return res.status(400).json({
        success: false,
        message: 'Your admin account does not have an assigned city',
      });
    }

    const client = await Client.create({
      businessName,
      ownerName,
      email,
      phone,
      gstNumber: gstNumber.trim().toUpperCase(),
      panNumber: panNumber.trim().toUpperCase(),
      logo: typeof logo === 'string' ? logo.trim() : '',
      address,
      state: adminState,
      city: adminCity,
      businessType,
      assignedAdminId: req.user._id,
    });

    const clientUser = await User.create({
      name: ownerName,
      email,
      password: loginPassword,
      role: 'client',
      clientId: client._id,
      status: 'active',
    });

    await seedDemoDataForClient({
      clientId: client._id,
      businessType,
      userId: clientUser._id,
    });

    await User.findByIdAndUpdate(req.user._id, {
      $addToSet: { assignedClients: client._id },
    });

    await logAudit({
      clientId: client._id,
      userId: req.user._id,
      action: 'ADMIN_CREATE_CLIENT',
      module: 'admin',
      entityId: client._id,
      details: { businessName, email, city: adminCity },
    });

    res.status(201).json({ success: true, client });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/admin/clients/:id/status
exports.updateAssignedClientStatus = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);
    if (!assignedIds.includes(req.params.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Client not assigned to you' });
    }

    const { status } = req.body;
    const client = await Client.findByIdAndUpdate(req.params.id, { status }, { new: true });
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    await logAudit({
      clientId: client._id,
      userId: req.user._id,
      action: 'ADMIN_UPDATE_CLIENT_STATUS',
      module: 'admin',
      entityId: client._id,
      details: { status },
    });

    res.json({ success: true, client });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/admin/clients/:id
exports.deleteAssignedClient = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);
    if (!assignedIds.includes(req.params.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Client not assigned to you' });
    }

    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    await User.updateMany({ role: 'admin' }, { $pull: { assignedClients: client._id } });
    await User.deleteMany({ clientId: client._id, role: 'client' });
    await Client.deleteOne({ _id: client._id });

    await logAudit({
      userId: req.user._id,
      action: 'ADMIN_DELETE_CLIENT',
      module: 'admin',
      entityId: client._id,
      details: { businessName: client.businessName, email: client.email },
    });

    res.json({ success: true, message: 'Client deleted' });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/admin/activity
exports.getAssignedActivity = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);
    const logs = await AuditLog.find({ clientId: { $in: assignedIds } })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('userId', 'name email role')
      .populate('clientId', 'businessName');
    res.json({ success: true, logs });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/admin/clients/:id/impersonate
exports.impersonateClient = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);
    if (!assignedIds.includes(req.params.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Client not assigned to you' });
    }

    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }
    if (client.status !== 'active') {
      return res.status(400).json({ success: false, message: 'Client account is deactivated' });
    }

    const clientUser = await User.findOne({ clientId: client._id, role: 'client' })
      .populate('clientId', 'businessName ownerName email phone address state city businessType status multiLocationEnabled settings');

    if (!clientUser) {
      return res.status(404).json({ success: false, message: 'Client login account not found' });
    }

    const accessToken = jwt.sign(
      { id: clientUser._id, role: clientUser.role, clientId: clientUser.clientId?._id || client._id },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || '1d' }
    );
    const refreshToken = jwt.sign(
      { id: clientUser._id },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: process.env.JWT_REFRESH_EXPIRE || '7d' }
    );

    const userObj = clientUser.toObject();
    delete userObj.password;
    delete userObj.refreshToken;

    await logAudit({
      clientId: client._id,
      userId: req.user._id,
      action: 'ADMIN_IMPERSONATE_CLIENT',
      module: 'admin',
      entityId: client._id,
      details: { businessName: client.businessName },
    });

    res.json({ success: true, accessToken, refreshToken, user: userObj });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/admin/notifications
exports.getNotifications = async (req, res, next) => {
  try {
    const [inbox, sent] = await Promise.all([
      Notification.find({ targetRole: 'admin', userId: req.user._id, type: { $ne: 'store_order' } })
        .populate('clientId', 'businessName city')
        .populate('senderId', 'name email role')
        .sort({ createdAt: -1 })
        .limit(50),
      Notification.find({ senderId: req.user._id })
        .populate('clientId', 'businessName')
        .sort({ createdAt: -1 })
        .limit(50),
    ]);
    res.json({ success: true, inbox, sent });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/admin/notifications
exports.sendNotification = async (req, res, next) => {
  try {
    const { mode, clientId, title, message } = req.body;
    if (!title || !message) {
      return res.status(400).json({ success: false, message: 'Title and message are required' });
    }

    if (mode === 'request_superadmin') {
      const doc = await Notification.create({
        type: 'support_request',
        targetRole: 'superadmin',
        title: title.trim(),
        message: message.trim(),
        senderId: req.user._id,
        senderName: `${req.user.name}${req.user.city ? ` (${req.user.city})` : ''}`,
        senderRole: 'admin',
      });
      return res.status(201).json({ success: true, notification: doc });
    }

    const assignedIds = await getAdminClientIds(req.user);
    const docs = [];
    const base = {
      type: 'announcement',
      targetRole: 'client',
      title: title.trim(),
      message: message.trim(),
      senderId: req.user._id,
      senderName: `${req.user.name} (Admin)`,
      senderRole: 'admin',
    };

    if (clientId && clientId !== 'all') {
      if (!assignedIds.includes(clientId)) {
        return res.status(403).json({ success: false, message: 'Client not assigned to you' });
      }
      docs.push({ ...base, clientId });
    } else {
      assignedIds.forEach((cid) => docs.push({ ...base, clientId: cid }));
    }

    if (docs.length === 0) {
      return res.status(400).json({ success: false, message: 'No clients available to notify' });
    }

    await Notification.insertMany(docs);
    res.status(201).json({ success: true, count: docs.length });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/admin/notifications/:id/read
exports.markNotificationRead = async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, targetRole: 'admin', userId: req.user._id },
      { isRead: true },
      { new: true }
    );
    if (!notification) return res.status(404).json({ success: false, message: 'Notification not found' });
    res.json({ success: true, notification });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/admin/store-orders
exports.getAdminStoreOrders = async (req, res, next) => {
  try {
    const assignedIds = await getAdminClientIds(req.user);
    const orders = await StoreOrder.find({ clientId: { $in: assignedIds } })
      .populate('clientId', 'businessName ownerName city state phone')
      .populate('processedBy', 'name role')
      .sort({ createdAt: -1 });
    res.json({ success: true, orders });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/admin/store-orders/:id/status
exports.updateAdminStoreOrderStatus = async (req, res, next) => {
  try {
    const { status, adminNote = '' } = req.body;
    if (!['accepted', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status. Admin can only accept or reject orders.' });
    }
    const assignedIds = await getAdminClientIds(req.user);
    const order = await StoreOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (!assignedIds.includes(order.clientId.toString())) {
      return res.status(403).json({ success: false, message: 'Forbidden: Order does not belong to your area clients' });
    }

    order.status = status;
    if (adminNote !== undefined) order.adminNote = String(adminNote).trim();
    order.processedBy = req.user._id;
    order.processedAt = new Date();
    await order.save();

    await Notification.create({
      clientId: order.clientId,
      type: 'store_order',
      targetRole: 'client',
      senderId: req.user._id,
      senderName: `${req.user.name} (Admin)`,
      senderRole: 'admin',
      title: `Store Order ${order.orderNumber} ${status.charAt(0).toUpperCase() + status.slice(1)}`,
      message: `Your order ${order.orderNumber} (₹${order.totalAmount.toLocaleString('en-IN')}) has been ${status}.${order.adminNote ? ` Note: ${order.adminNote}` : ''}`,
      entityId: order._id,
    });

    await logAudit({
      clientId: order.clientId,
      userId: req.user._id,
      action: `STORE_ORDER_${status.toUpperCase()}`,
      module: 'admin',
      entityId: order._id,
      details: { orderNumber: order.orderNumber, status, adminNote: order.adminNote },
    });

    res.json({ success: true, order });
  } catch (error) {
    next(error);
  }
};
