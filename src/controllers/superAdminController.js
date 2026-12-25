const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Client = require('../models/Client');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const PlatformSettings = require('../models/PlatformSettings');
const { logAudit } = require('../utils/auditLogger');
const { seedDemoDataForClient } = require('../utils/demoClientSeeder');

// GET /api/v1/superadmin/dashboard
exports.getDashboard = async (req, res, next) => {
  try {
    const [
      totalClients,
      activeClients,
      inactiveClients,
      totalAdmins,
      activeAdmins,
      totalProducts,
      totalActiveTags,
      recentClients,
      recentActivity,
    ] = await Promise.all([
      Client.countDocuments(),
      Client.countDocuments({ status: 'active' }),
      Client.countDocuments({ status: 'inactive' }),
      User.countDocuments({ role: 'admin' }),
      User.countDocuments({ role: 'admin', status: 'active' }),
      Product.countDocuments({ status: 'active' }),
      RfidTag.countDocuments({ status: 'active' }),
      Client.find().sort({ createdAt: -1 }).limit(5).populate('assignedAdminId', 'name email'),
      AuditLog.find().sort({ createdAt: -1 }).limit(15).populate('userId', 'name email role').populate('clientId', 'businessName'),
    ]);

    res.json({
      success: true,
      stats: {
        totalClients,
        activeClients,
        inactiveClients,
        totalAdmins,
        activeAdmins,
        totalProducts,
        totalActiveTags,
      },
      recentClients,
      recentActivity,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/admins
exports.createAdmin = async (req, res, next) => {
  try {
    const { name, email, password, state = '', city = '', assignedClients = [] } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required' });
    }

    const cleanState = state.trim();
    const cleanCity = city.trim();
    let finalAssignedClients = [...assignedClients];

    if (cleanCity && finalAssignedClients.length === 0) {
      const escapedCity = cleanCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const cityClients = await Client.find({ city: new RegExp(`^${escapedCity}$`, 'i') }).select('_id');
      finalAssignedClients = cityClients.map((c) => c._id);
    }

    const admin = await User.create({
      name,
      email,
      password,
      role: 'admin',
      state: cleanState,
      city: cleanCity,
      assignedClients: finalAssignedClients,
      status: 'active',
    });

    if (finalAssignedClients.length > 0) {
      await Client.updateMany(
        { _id: { $in: finalAssignedClients } },
        { assignedAdminId: admin._id }
      );
    }

    await logAudit({
      userId: req.user._id,
      action: 'CREATE_ADMIN',
      module: 'superadmin',
      entityId: admin._id,
      details: { email: admin.email, city: cleanCity, assignedClients: finalAssignedClients },
    });

    const result = admin.toObject();
    delete result.password;
    res.status(201).json({ success: true, admin: result });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/admins
exports.listAdmins = async (req, res, next) => {
  try {
    const admins = await User.find({ role: 'admin' })
      .populate('assignedClients', 'businessName status businessType city')
      .sort({ createdAt: -1 });
    res.json({ success: true, admins });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/superadmin/admins/:id
exports.updateAdmin = async (req, res, next) => {
  try {
    const { name, email, status, state, city, assignedClients, password } = req.body;
    const admin = await User.findOne({ _id: req.params.id, role: 'admin' });
    if (!admin) {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }

    if (name !== undefined) admin.name = name;
    if (email !== undefined) admin.email = email.toLowerCase().trim();
    if (status !== undefined) admin.status = status;
    if (state !== undefined) admin.state = state.trim();
    if (city !== undefined) admin.city = city.trim();
    if (assignedClients !== undefined) {
      admin.assignedClients = assignedClients;
      await Client.updateMany({ assignedAdminId: admin._id }, { assignedAdminId: null });
      if (assignedClients.length > 0) {
        await Client.updateMany({ _id: { $in: assignedClients } }, { assignedAdminId: admin._id });
      }
    }
    if (password) admin.password = password;

    await admin.save();

    await logAudit({
      userId: req.user._id,
      action: 'UPDATE_ADMIN',
      module: 'superadmin',
      entityId: admin._id,
      details: { status: admin.status, state: admin.state, city: admin.city, assignedClients: admin.assignedClients },
    });

    const result = await User.findById(admin._id).populate('assignedClients', 'businessName status city');
    res.json({ success: true, admin: result });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/superadmin/admins/:id
exports.deleteAdmin = async (req, res, next) => {
  try {
    const admin = await User.findOne({ _id: req.params.id, role: 'admin' });
    if (!admin) {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }

    await Client.updateMany({ assignedAdminId: admin._id }, { assignedAdminId: null });
    await User.deleteOne({ _id: admin._id });

    await logAudit({
      userId: req.user._id,
      action: 'DELETE_ADMIN',
      module: 'superadmin',
      entityId: admin._id,
      details: { email: admin.email, name: admin.name },
    });

    res.json({ success: true, message: 'Admin account deleted' });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/admins/:id/impersonate
exports.impersonateAdmin = async (req, res, next) => {
  try {
    const admin = await User.findOne({ _id: req.params.id, role: 'admin' })
      .populate('assignedClients', 'businessName ownerName email city businessType status');
    if (!admin) {
      return res.status(404).json({ success: false, message: 'Admin not found' });
    }
    if (admin.status !== 'active') {
      return res.status(400).json({ success: false, message: 'Activate this admin before logging in' });
    }

    const userObj = admin.toObject();
    delete userObj.password;
    delete userObj.refreshToken;

    if (userObj.city) {
      const escapedCity = userObj.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const cityClients = await Client.find({ city: new RegExp(`^${escapedCity}$`, 'i') })
        .select('businessName ownerName email businessType city status');
      const existingIds = new Set((userObj.assignedClients || []).map((c) => c._id.toString()));
      const merged = [...(userObj.assignedClients || [])];
      cityClients.forEach((c) => {
        if (!existingIds.has(c._id.toString())) merged.push(c);
      });
      userObj.assignedClients = merged;
    }

    const accessToken = jwt.sign(
      { id: admin._id, role: admin.role, clientId: admin.clientId },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || '1d' }
    );
    const refreshToken = jwt.sign(
      { id: admin._id },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: process.env.JWT_REFRESH_EXPIRE || '7d' }
    );

    await logAudit({
      userId: req.user._id,
      action: 'IMPERSONATE_ADMIN',
      module: 'superadmin',
      entityId: admin._id,
      details: { email: admin.email, name: admin.name },
    });

    res.json({ success: true, accessToken, refreshToken, user: userObj });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/clients
exports.listClients = async (req, res, next) => {
  try {
    const [clients, tagCounts] = await Promise.all([
      Client.find()
        .populate('assignedAdminId', 'name email city')
        .sort({ createdAt: -1 })
        .lean(),
      RfidTag.aggregate([
        {
          $group: {
            _id: '$clientId',
            totalTags: { $sum: 1 },
            activeTags: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const tagMap = new Map(tagCounts.map((t) => [String(t._id), t]));
    const enriched = clients.map((c) => {
      const counts = tagMap.get(String(c._id));
      return {
        ...c,
        totalTags: counts?.totalTags || 0,
        activeTags: counts?.activeTags || 0,
      };
    });

    res.json({ success: true, clients: enriched });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/clients
exports.createClient = async (req, res, next) => {
  try {
    const {
      businessName,
      ownerName,
      email,
      phone,
      gstNumber = '',
      panNumber = '',
      logo = '',
      address,
      state = '',
      city = '',
      businessType,
      assignedAdminId,
      multiLocationEnabled,
      loginPassword,
    } = req.body;

    if (!businessName || !ownerName || !email || !loginPassword) {
      return res.status(400).json({
        success: false,
        message: 'businessName, ownerName, email, and loginPassword are required',
      });
    }

    const cleanState = state.trim();
    const cleanCity = city.trim();
    let finalAssignedAdminId = assignedAdminId || null;

    if (!finalAssignedAdminId && cleanCity) {
      const escapedCity = cleanCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const cityAdmin = await User.findOne({
        role: 'admin',
        status: 'active',
        city: new RegExp(`^${escapedCity}$`, 'i'),
      }).select('_id');
      if (cityAdmin) finalAssignedAdminId = cityAdmin._id;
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
      state: cleanState,
      city: cleanCity,
      businessType,
      assignedAdminId: finalAssignedAdminId,
      multiLocationEnabled: Boolean(multiLocationEnabled),
    });

    // Create primary client user account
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

    if (finalAssignedAdminId) {
      await User.findByIdAndUpdate(finalAssignedAdminId, {
        $addToSet: { assignedClients: client._id },
      });
    }

    await logAudit({
      clientId: client._id,
      userId: req.user._id,
      action: 'CREATE_CLIENT',
      module: 'superadmin',
      entityId: client._id,
      details: { businessName, email, city: cleanCity },
    });

    res.status(201).json({
      success: true,
      client,
      clientUser: { _id: clientUser._id, email: clientUser.email, role: clientUser.role },
    });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/superadmin/clients/:id
exports.updateClient = async (req, res, next) => {
  try {
    const updates = req.body;
    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    const allowed = [
      'businessName',
      'ownerName',
      'email',
      'phone',
      'gstNumber',
      'panNumber',
      'logo',
      'address',
      'state',
      'city',
      'businessType',
      'assignedAdminId',
      'multiLocationEnabled',
      'settings',
    ];
    allowed.forEach((field) => {
      if (updates[field] !== undefined) client[field] = updates[field];
    });

    if (updates.city && !updates.assignedAdminId) {
      const escapedCity = updates.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const cityAdmin = await User.findOne({
        role: 'admin',
        status: 'active',
        city: new RegExp(`^${escapedCity}$`, 'i'),
      }).select('_id');
      if (cityAdmin) {
        client.assignedAdminId = cityAdmin._id;
        await User.updateMany({ role: 'admin' }, { $pull: { assignedClients: client._id } });
        await User.findByIdAndUpdate(cityAdmin._id, { $addToSet: { assignedClients: client._id } });
      }
    }

    if (updates.assignedAdminId !== undefined) {
      await User.updateMany({ role: 'admin' }, { $pull: { assignedClients: client._id } });
      if (updates.assignedAdminId) {
        await User.findByIdAndUpdate(updates.assignedAdminId, {
          $addToSet: { assignedClients: client._id },
        });
      }
    }

    await client.save();

    await logAudit({
      clientId: client._id,
      userId: req.user._id,
      action: 'UPDATE_CLIENT',
      module: 'superadmin',
      entityId: client._id,
      details: updates,
    });

    res.json({ success: true, client });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/superadmin/clients/:id/status
exports.updateClientStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['active', 'inactive'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Status must be active or inactive' });
    }

    const client = await Client.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    await User.updateMany({ clientId: client._id }, { status });

    await logAudit({
      clientId: client._id,
      userId: req.user._id,
      action: 'UPDATE_CLIENT_STATUS',
      module: 'superadmin',
      entityId: client._id,
      details: { status },
    });

    res.json({ success: true, client });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/settings
exports.getPlatformSettings = async (req, res, next) => {
  try {
    let settings = await PlatformSettings.findOne();
    if (!settings) {
      settings = await PlatformSettings.create({});
    }
    res.json({ success: true, settings });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/superadmin/settings
exports.updatePlatformSettings = async (req, res, next) => {
  try {
    let settings = await PlatformSettings.findOne();
    if (!settings) {
      settings = await PlatformSettings.create(req.body);
    } else {
      Object.assign(settings, req.body);
      await settings.save();
    }

    await logAudit({
      userId: req.user._id,
      action: 'UPDATE_PLATFORM_SETTINGS',
      module: 'superadmin',
      entityId: settings._id,
      details: req.body,
    });

    res.json({ success: true, settings });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/audit-logs
exports.getSystemAuditLogs = async (req, res, next) => {
  try {
    const logs = await AuditLog.find()
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('userId', 'name email role')
      .populate('clientId', 'businessName');
    res.json({ success: true, logs });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/notifications
exports.getNotifications = async (req, res, next) => {
  try {
    const [inbox, sent] = await Promise.all([
      Notification.find({ targetRole: 'superadmin' })
        .populate('clientId', 'businessName city')
        .populate('senderId', 'name email role city')
        .sort({ createdAt: -1 })
        .limit(50),
      Notification.find({ senderId: req.user._id })
        .populate('clientId', 'businessName')
        .populate('userId', 'name city')
        .sort({ createdAt: -1 })
        .limit(50),
    ]);
    res.json({ success: true, inbox, sent });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/notifications
exports.sendNotification = async (req, res, next) => {
  try {
    const { recipientType, recipientId, title, message } = req.body;
    if (!title || !message) {
      return res.status(400).json({ success: false, message: 'Title and message are required' });
    }

    const docs = [];
    const base = {
      type: 'announcement',
      title: title.trim(),
      message: message.trim(),
      senderId: req.user._id,
      senderName: req.user.name || 'Super Admin',
      senderRole: 'superadmin',
    };

    if (recipientType === 'specific_admin' && recipientId) {
      docs.push({ ...base, targetRole: 'admin', userId: recipientId });
    } else if (recipientType === 'specific_client' && recipientId) {
      docs.push({ ...base, targetRole: 'client', clientId: recipientId });
    } else {
      if (recipientType === 'all_admins' || recipientType === 'all') {
        const admins = await User.find({ role: 'admin', status: 'active' }).select('_id');
        admins.forEach((a) => docs.push({ ...base, targetRole: 'admin', userId: a._id }));
      }
      if (recipientType === 'all_clients' || recipientType === 'all') {
        const clients = await Client.find({ status: 'active' }).select('_id');
        clients.forEach((c) => docs.push({ ...base, targetRole: 'client', clientId: c._id }));
      }
    }

    if (docs.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid recipients found' });
    }

    await Notification.insertMany(docs);
    res.status(201).json({ success: true, count: docs.length });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/superadmin/notifications/:id/read
exports.markNotificationRead = async (req, res, next) => {
  try {
    const notification = await Notification.findByIdAndUpdate(
      req.params.id,
      { isRead: true },
      { new: true }
    );
    if (!notification) return res.status(404).json({ success: false, message: 'Notification not found' });
    res.json({ success: true, notification });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/superadmin/clients/:id
exports.deleteClient = async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    await User.updateMany({ role: 'admin' }, { $pull: { assignedClients: client._id } });
    await User.deleteMany({ clientId: client._id, role: 'client' });
    await Client.deleteOne({ _id: client._id });

    await logAudit({
      userId: req.user._id,
      action: 'DELETE_CLIENT',
      module: 'superadmin',
      entityId: client._id,
      details: { businessName: client.businessName, email: client.email },
    });

    res.json({ success: true, message: 'Client deleted' });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/clients/:id/impersonate
exports.impersonateClient = async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }
    if (client.status !== 'active') {
      return res.status(400).json({ success: false, message: 'Activate this client before logging in' });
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
      action: 'IMPERSONATE_CLIENT',
      module: 'superadmin',
      entityId: client._id,
      details: { businessName: client.businessName },
    });

    res.json({ success: true, accessToken, refreshToken, user: userObj });
  } catch (error) {
    next(error);
  }
};
