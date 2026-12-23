const Client = require('../models/Client');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const ScanSession = require('../models/ScanSession');
const AuditLog = require('../models/AuditLog');
const { logAudit } = require('../utils/auditLogger');

// GET /api/v1/admin/dashboard
exports.getDashboard = async (req, res, next) => {
  try {
    const assignedIds = req.user.assignedClients || [];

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
    const assignedIds = req.user.assignedClients || [];
    const clients = await Client.find({ _id: { $in: assignedIds } }).sort({ businessName: 1 });
    res.json({ success: true, clients });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/admin/clients/:id
exports.getClientDetails = async (req, res, next) => {
  try {
    const assignedIds = (req.user.assignedClients || []).map((id) => id.toString());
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
    const assignedIds = (req.user.assignedClients || []).map((id) => id.toString());
    if (!assignedIds.includes(req.params.id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: Client not assigned to you' });
    }

    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    const allowed = ['phone', 'address', 'businessType', 'multiLocationEnabled', 'settings'];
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

// GET /api/v1/admin/activity
exports.getAssignedActivity = async (req, res, next) => {
  try {
    const assignedIds = req.user.assignedClients || [];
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
