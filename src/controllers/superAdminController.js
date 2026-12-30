const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Client = require('../models/Client');
const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const PlatformSettings = require('../models/PlatformSettings');
const StoreOrder = require('../models/StoreOrder');
const StoreProduct = require('../models/StoreProduct');
const StoreCategory = require('../models/StoreCategory');
const ScanSession = require('../models/ScanSession');
const ScanRecord = require('../models/ScanRecord');
const InventoryTransaction = require('../models/InventoryTransaction');
const Invoice = require('../models/Invoice');
const PrintJob = require('../models/PrintJob');
const mongoose = require('mongoose');
const { ensureStoreCatalogSeeded, ensureStoreCategoriesSeeded } = require('../utils/seedStoreCatalog');
const { uploadImageToR2 } = require('../services/r2Storage');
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
      totalTagsCount,
      recentClients,
      recentActivity,
      allStoreOrders,
      storeProductsCount,
      storeCategoriesCount,
      unreadNotifications,
      recentNotifications,
    ] = await Promise.all([
      Client.countDocuments(),
      Client.countDocuments({ status: 'active' }),
      Client.countDocuments({ status: 'inactive' }),
      User.countDocuments({ role: 'admin' }),
      User.countDocuments({ role: 'admin', status: 'active' }),
      Product.countDocuments({ status: 'active' }),
      RfidTag.countDocuments({ status: 'active' }),
      RfidTag.countDocuments(),
      Client.find().sort({ createdAt: -1 }).limit(8).populate('assignedAdminId', 'name email'),
      AuditLog.find().sort({ createdAt: -1 }).limit(15).populate('userId', 'name email role').populate('clientId', 'businessName'),
      StoreOrder.find().sort({ createdAt: -1 }).populate('clientId', 'businessName city').lean(),
      StoreProduct.countDocuments({ isActive: true }),
      StoreCategory.countDocuments({ isActive: true }),
      Notification.countDocuments({ targetRole: 'superadmin', type: { $ne: 'store_order' }, isRead: false }),
      Notification.find({ targetRole: 'superadmin', type: { $ne: 'store_order' } })
        .populate('clientId', 'businessName city')
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
    ]);

    const pendingOrders = allStoreOrders.filter((o) => o.status === 'pending').length;
    const acceptedOrders = allStoreOrders.filter((o) => o.status === 'accepted').length;
    const completedOrders = allStoreOrders.filter((o) => o.status === 'completed').length;
    const totalOrderValue = allStoreOrders
      .filter((o) => o.status !== 'rejected' && o.status !== 'cancelled')
      .reduce((sum, o) => sum + (o.totalAmount || 0), 0);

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
        totalTagsCount,
        totalStoreOrders: allStoreOrders.length,
        pendingOrders,
        acceptedOrders,
        completedOrders,
        totalOrderValue,
        storeProductsCount,
        storeCategoriesCount,
        unreadNotifications,
      },
      recentClients,
      recentActivity,
      recentOrders: allStoreOrders.slice(0, 8),
      recentNotifications,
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

// GET /api/v1/superadmin/store-orders
exports.getAllStoreOrders = async (req, res, next) => {
  try {
    const orders = await StoreOrder.find()
      .populate({
        path: 'clientId',
        select: 'businessName ownerName city state phone assignedAdminId',
        populate: { path: 'assignedAdminId', select: 'name city' },
      })
      .populate('processedBy', 'name role')
      .sort({ createdAt: -1 });
    res.json({ success: true, orders });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/superadmin/store-orders/:id/status
exports.updateSuperAdminStoreOrderStatus = async (req, res, next) => {
  try {
    const { status, adminNote = '', courierName = '', trackingNumber = '', estimatedDelivery } = req.body;
    if (!['accepted', 'shipped', 'rejected', 'completed'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status. Use accepted, shipped, rejected, or completed.',
      });
    }
    const order = await StoreOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const now = new Date();
    order.status = status;
    if (adminNote !== undefined) order.adminNote = String(adminNote).trim();
    if (courierName) order.courierName = String(courierName).trim();
    if (trackingNumber) order.trackingNumber = String(trackingNumber).trim();
    if (estimatedDelivery) {
      const parsedEst = new Date(estimatedDelivery);
      if (!Number.isNaN(parsedEst.getTime())) order.estimatedDelivery = parsedEst;
    }
    order.processedBy = req.user._id;
    order.processedAt = now;
    if (status === 'accepted' && !order.acceptedAt) order.acceptedAt = now;
    if (status === 'shipped') {
      if (!order.acceptedAt) order.acceptedAt = now;
      order.shippedAt = now;
    }
    if (status === 'completed') {
      if (!order.acceptedAt) order.acceptedAt = now;
      if (!order.shippedAt) order.shippedAt = now;
      order.deliveredAt = now;
    }

    const titleMap = {
      accepted: 'Order Accepted',
      shipped: 'Shipped / Dispatched',
      completed: 'Delivered',
      rejected: 'Order Rejected',
    };
    const defaultNoteMap = {
      accepted: 'Confirmed by Super Admin',
      shipped: order.trackingNumber
        ? `Dispatched via ${order.courierName || 'Courier'} (Tracking: ${order.trackingNumber})`
        : 'Dispatched from VizTags Warehouse',
      completed: 'Order delivered to shop',
      rejected: 'Cancelled by Super Admin',
    };
    order.trackingHistory = order.trackingHistory || [];
    order.trackingHistory.push({
      status,
      title: titleMap[status] || status,
      note: order.adminNote || defaultNoteMap[status] || '',
      timestamp: now,
      updatedByName: 'Super Admin',
    });
    await order.save();

    await Notification.create({
      clientId: order.clientId,
      type: 'store_order',
      targetRole: 'client',
      senderId: req.user._id,
      senderName: 'Super Admin',
      senderRole: 'superadmin',
      title: `Store Order ${order.orderNumber} ${status.charAt(0).toUpperCase() + status.slice(1)}`,
      message: `Your order ${order.orderNumber} (₹${order.totalAmount.toLocaleString('en-IN')}) has been ${status}.${order.adminNote ? ` Note: ${order.adminNote}` : ''}`,
      entityId: order._id,
    });

    await logAudit({
      clientId: order.clientId,
      userId: req.user._id,
      action: `SUPERADMIN_STORE_ORDER_${status.toUpperCase()}`,
      module: 'superadmin',
      entityId: order._id,
      details: { orderNumber: order.orderNumber, status, adminNote: order.adminNote },
    });

    res.json({ success: true, order });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/store-products
exports.listStoreProducts = async (req, res, next) => {
  try {
    await ensureStoreCatalogSeeded();
    const products = await StoreProduct.find().sort({ category: 1, createdAt: -1 }).lean();
    res.json({ success: true, products });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/store-products
exports.createStoreProduct = async (req, res, next) => {
  try {
    const { name, category = 'RFID Tags', unitLabel = '1 Unit', price, mrp = 0, minQty = 1, specs = '', image = '', isActive = true } = req.body;
    if (!name || price === undefined) {
      return res.status(400).json({ success: false, message: 'Product name and price are required' });
    }
    const storedImage = image
      ? await uploadImageToR2({ dataUrl: image, folder: 'store-products', fileNameHint: name })
      : '';
    const product = await StoreProduct.create({
      name: String(name).trim(),
      category,
      unitLabel: String(unitLabel || '1 Unit').trim(),
      price: Math.max(0, Number(price) || 0),
      mrp: Math.max(0, Number(mrp) || 0),
      minQty: Math.max(1, Number(minQty) || 1),
      specs: String(specs || '').trim(),
      image: storedImage,
      isActive: Boolean(isActive),
    });
    res.status(201).json({ success: true, product });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/superadmin/store-products/:id
exports.updateStoreProduct = async (req, res, next) => {
  try {
    const product = await StoreProduct.findById(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: 'Store product not found' });

    const { name, category, unitLabel, price, mrp, minQty, specs, image, isActive } = req.body;
    if (name !== undefined) product.name = String(name).trim();
    if (category !== undefined) product.category = category;
    if (unitLabel !== undefined) product.unitLabel = String(unitLabel).trim();
    if (price !== undefined) product.price = Math.max(0, Number(price) || 0);
    if (mrp !== undefined) product.mrp = Math.max(0, Number(mrp) || 0);
    if (minQty !== undefined) product.minQty = Math.max(1, Number(minQty) || 1);
    if (specs !== undefined) product.specs = String(specs).trim();
    if (isActive !== undefined) product.isActive = Boolean(isActive);
    if (image !== undefined) {
      product.image = image
        ? await uploadImageToR2({ dataUrl: image, folder: 'store-products', fileNameHint: product.name })
        : '';
    }
    await product.save();
    res.json({ success: true, product });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/superadmin/store-products/:id
exports.deleteStoreProduct = async (req, res, next) => {
  try {
    const deleted = await StoreProduct.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Store product not found' });
    res.json({ success: true, message: 'Store product deleted' });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/store-categories
exports.listStoreCategories = async (req, res, next) => {
  try {
    await ensureStoreCategoriesSeeded();
    const categories = await StoreCategory.find().sort({ createdAt: 1 }).lean();
    res.json({ success: true, categories });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/store-categories
exports.createStoreCategory = async (req, res, next) => {
  try {
    const { name, image = '/store/tag-hang.jpg' } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Category name is required' });
    }
    const storedImage = image
      ? await uploadImageToR2({ dataUrl: image, folder: 'store-categories', fileNameHint: name })
      : '/store/tag-hang.jpg';
    const category = await StoreCategory.create({
      name: String(name).trim(),
      image: storedImage,
      isActive: true,
    });
    res.status(201).json({ success: true, category });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/superadmin/store-categories/:id
exports.updateStoreCategory = async (req, res, next) => {
  try {
    const category = await StoreCategory.findById(req.params.id);
    if (!category) return res.status(404).json({ success: false, message: 'Store category not found' });

    const oldName = category.name;
    const { name, image } = req.body;
    if (name !== undefined && String(name).trim()) {
      category.name = String(name).trim();
    }
    if (image !== undefined) {
      category.image = image
        ? await uploadImageToR2({ dataUrl: image, folder: 'store-categories', fileNameHint: category.name })
        : '/store/tag-hang.jpg';
    }
    await category.save();

    if (oldName !== category.name) {
      await StoreProduct.updateMany({ category: oldName }, { category: category.name });
    }
    res.json({ success: true, category });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/superadmin/store-categories/:id
exports.deleteStoreCategory = async (req, res, next) => {
  try {
    const deleted = await StoreCategory.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Store category not found' });
    res.json({ success: true, message: 'Store category deleted' });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/clients/:id/analytics
exports.getClientAnalytics = async (req, res, next) => {
  try {
    const clientId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(clientId)) {
      return res.status(400).json({ success: false, message: 'Invalid client ID' });
    }
    const objId = new mongoose.Types.ObjectId(clientId);

    const [
      scanSessionsCount,
      totalTagsScanned,
      productsCount,
      totalTagsCount,
      activeTagsCount,
      invoicesAgg,
      printJobsCount,
      stockInCount,
      stockOutCount,
      recentSessions,
      recentActivity,
      loginHistory,
      clientUsers,
      products,
      recentTags,
      recentInvoices,
    ] = await Promise.all([
      ScanSession.countDocuments({ clientId: objId }),
      ScanRecord.countDocuments({ clientId: objId }),
      Product.countDocuments({ clientId: objId, status: 'active' }),
      RfidTag.countDocuments({ clientId: objId }),
      RfidTag.countDocuments({ clientId: objId, status: 'active' }),
      Invoice.aggregate([
        { $match: { clientId: objId } },
        { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: '$grandTotal' } } },
      ]),
      PrintJob.countDocuments({ clientId: objId }),
      InventoryTransaction.aggregate([
        { $match: { clientId: objId, transactionType: 'stock_in' } },
        { $group: { _id: null, qty: { $sum: '$quantity' } } },
      ]),
      InventoryTransaction.aggregate([
        { $match: { clientId: objId, transactionType: { $in: ['sale', 'stock_out'] } } },
        { $group: { _id: null, qty: { $sum: '$quantity' } } },
      ]),
      ScanSession.find({ clientId: objId }).sort({ createdAt: -1 }).limit(10).lean(),
      AuditLog.find({ clientId: objId })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('userId', 'name role')
        .lean(),
      AuditLog.find({ clientId: objId, action: { $in: ['LOGIN', 'LOGOUT'] } })
        .sort({ createdAt: -1 })
        .limit(30)
        .populate('userId', 'name email role')
        .lean(),
      User.find({ clientId: objId }).select('name email role lastLoginAt').lean(),
      Product.find({ clientId: objId, status: 'active' })
        .populate('categoryId', 'categoryName')
        .populate('subCategoryId', 'categoryName')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      RfidTag.find({ clientId: objId })
        .populate('productId', 'productName SKU')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      Invoice.find({ clientId: objId })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
    ]);

    const lastLoginAt =
      loginHistory.find((l) => l.action === 'LOGIN')?.createdAt ||
      clientUsers.map((u) => u.lastLoginAt).filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0] ||
      null;

    res.json({
      success: true,
      analytics: {
        scanSessionsCount,
        totalTagsScanned,
        productsCount,
        totalTagsCount,
        activeTagsCount,
        billsCount: invoicesAgg[0]?.count || 0,
        totalRevenue: invoicesAgg[0]?.revenue || 0,
        printJobsCount,
        stockInCount: stockInCount[0]?.qty || 0,
        stockOutCount: stockOutCount[0]?.qty || 0,
        recentSessions,
        recentActivity,
        loginHistory,
        lastLoginAt,
        products,
        recentTags,
        recentInvoices,
      },
    });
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
      Notification.find({ targetRole: 'superadmin', type: { $ne: 'store_order' } })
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

// PATCH /api/v1/superadmin/notifications/:id/ticket-status
exports.updateTicketStatus = async (req, res, next) => {
  try {
    const { status, note = '' } = req.body;
    if (!['accepted', 'in_progress', 'resolved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket status.' });
    }

    const notification = await Notification.findById(req.params.id);
    if (!notification) return res.status(404).json({ success: false, message: 'Ticket not found' });

    const now = new Date();
    const titleMap = {
      accepted: 'Complaint Accepted',
      in_progress: 'Work In Progress',
      resolved: 'Complaint Resolved',
      rejected: 'Complaint Closed / Rejected',
    };
    const defaultNoteMap = {
      accepted: 'Reviewed and accepted by Super Admin',
      in_progress: 'Support team is working on this issue',
      resolved: 'Issue has been resolved',
      rejected: 'Closed by Super Admin',
    };

    const entry = {
      status,
      title: titleMap[status],
      note: String(note || '').trim() || defaultNoteMap[status],
      timestamp: now,
      updatedByName: req.user.name || 'Super Admin',
    };

    const filter = notification.ticketId
      ? { ticketId: notification.ticketId, type: 'support_request' }
      : { clientId: notification.clientId, title: notification.title, type: 'support_request' };

    const matchingDocs = await Notification.find(filter);
    for (const doc of matchingDocs) {
      if (!doc.ticketHistory || doc.ticketHistory.length === 0) {
        doc.ticketHistory = [
          {
            status: 'submitted',
            title: 'Complaint Submitted',
            note: 'Ticket raised to support team',
            timestamp: doc.createdAt || now,
            updatedByName: doc.senderName || 'Client',
          },
        ];
      }
      doc.ticketStatus = status;
      doc.isRead = true;
      if (status === 'accepted' && !doc.acceptedAt) doc.acceptedAt = now;
      if (status === 'in_progress') {
        if (!doc.acceptedAt) doc.acceptedAt = now;
        doc.inProgressAt = now;
      }
      if (status === 'resolved') {
        if (!doc.acceptedAt) doc.acceptedAt = now;
        doc.resolvedAt = now;
      }
      if (status === 'rejected') doc.rejectedAt = now;
      if (note) doc.resolutionNote = String(note).trim();
      doc.ticketHistory.push(entry);
      await doc.save();
    }

    if (notification.clientId) {
      await Notification.create({
        clientId: notification.clientId,
        type: 'system',
        targetRole: 'client',
        title: `${titleMap[status]}: ${notification.title}`,
        message: entry.note,
        senderId: req.user._id,
        senderName: req.user.name || 'Super Admin',
        senderRole: 'superadmin',
      });
    }

    const updated = await Notification.findById(notification._id);
    res.json({ success: true, notification: updated });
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

// GET /api/v1/superadmin/store-orders
exports.getAllStoreOrders = async (req, res, next) => {
  try {
    const orders = await StoreOrder.find()
      .populate({
        path: 'clientId',
        select: 'businessName ownerName city state phone assignedAdminId',
        populate: { path: 'assignedAdminId', select: 'name city' },
      })
      .populate('processedBy', 'name role')
      .sort({ createdAt: -1 });
    res.json({ success: true, orders });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/superadmin/store-orders/:id/status
exports.updateSuperAdminStoreOrderStatus = async (req, res, next) => {
  try {
    const { status, adminNote = '', courierName = '', trackingNumber = '', estimatedDelivery } = req.body;
    if (!['accepted', 'shipped', 'rejected', 'completed'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status. Use accepted, shipped, rejected, or completed.',
      });
    }
    const order = await StoreOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const now = new Date();
    order.status = status;
    if (adminNote !== undefined) order.adminNote = String(adminNote).trim();
    if (courierName) order.courierName = String(courierName).trim();
    if (trackingNumber) order.trackingNumber = String(trackingNumber).trim();
    if (estimatedDelivery) {
      const parsedEst = new Date(estimatedDelivery);
      if (!Number.isNaN(parsedEst.getTime())) order.estimatedDelivery = parsedEst;
    }
    order.processedBy = req.user._id;
    order.processedAt = now;
    if (status === 'accepted' && !order.acceptedAt) order.acceptedAt = now;
    if (status === 'shipped') {
      if (!order.acceptedAt) order.acceptedAt = now;
      order.shippedAt = now;
    }
    if (status === 'completed') {
      if (!order.acceptedAt) order.acceptedAt = now;
      if (!order.shippedAt) order.shippedAt = now;
      order.deliveredAt = now;
    }

    const titleMap = {
      accepted: 'Order Accepted',
      shipped: 'Shipped / Dispatched',
      completed: 'Delivered',
      rejected: 'Order Rejected',
    };
    const defaultNoteMap = {
      accepted: 'Confirmed by Super Admin',
      shipped: order.trackingNumber
        ? `Dispatched via ${order.courierName || 'Courier'} (Tracking: ${order.trackingNumber})`
        : 'Dispatched from VizTags Warehouse',
      completed: 'Order delivered to shop',
      rejected: 'Cancelled by Super Admin',
    };
    order.trackingHistory = order.trackingHistory || [];
    order.trackingHistory.push({
      status,
      title: titleMap[status] || status,
      note: order.adminNote || defaultNoteMap[status] || '',
      timestamp: now,
      updatedByName: 'Super Admin',
    });
    await order.save();

    await Notification.create({
      clientId: order.clientId,
      type: 'store_order',
      targetRole: 'client',
      senderId: req.user._id,
      senderName: 'Super Admin',
      senderRole: 'superadmin',
      title: `Store Order ${order.orderNumber} ${status.charAt(0).toUpperCase() + status.slice(1)}`,
      message: `Your order ${order.orderNumber} (₹${order.totalAmount.toLocaleString('en-IN')}) has been ${status}.${order.adminNote ? ` Note: ${order.adminNote}` : ''}`,
      entityId: order._id,
    });

    await logAudit({
      clientId: order.clientId,
      userId: req.user._id,
      action: `SUPERADMIN_STORE_ORDER_${status.toUpperCase()}`,
      module: 'superadmin',
      entityId: order._id,
      details: { orderNumber: order.orderNumber, status, adminNote: order.adminNote },
    });

    res.json({ success: true, order });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/store-products
exports.listStoreProducts = async (req, res, next) => {
  try {
    await ensureStoreCatalogSeeded();
    const products = await StoreProduct.find().sort({ category: 1, createdAt: -1 }).lean();
    res.json({ success: true, products });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/store-products
exports.createStoreProduct = async (req, res, next) => {
  try {
    const { name, category = 'RFID Tags', unitLabel = '1 Unit', price, mrp = 0, minQty = 1, specs = '', image = '', isActive = true } = req.body;
    if (!name || price === undefined) {
      return res.status(400).json({ success: false, message: 'Product name and price are required' });
    }
    const storedImage = image
      ? await uploadImageToR2({ dataUrl: image, folder: 'store-products', fileNameHint: name })
      : '';
    const product = await StoreProduct.create({
      name: String(name).trim(),
      category,
      unitLabel: String(unitLabel || '1 Unit').trim(),
      price: Math.max(0, Number(price) || 0),
      mrp: Math.max(0, Number(mrp) || 0),
      minQty: Math.max(1, Number(minQty) || 1),
      specs: String(specs || '').trim(),
      image: storedImage,
      isActive: Boolean(isActive),
    });
    res.status(201).json({ success: true, product });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/superadmin/store-products/:id
exports.updateStoreProduct = async (req, res, next) => {
  try {
    const product = await StoreProduct.findById(req.params.id);
    if (!product) return res.status(404).json({ success: false, message: 'Store product not found' });

    const { name, category, unitLabel, price, mrp, minQty, specs, image, isActive } = req.body;
    if (name !== undefined) product.name = String(name).trim();
    if (category !== undefined) product.category = category;
    if (unitLabel !== undefined) product.unitLabel = String(unitLabel).trim();
    if (price !== undefined) product.price = Math.max(0, Number(price) || 0);
    if (mrp !== undefined) product.mrp = Math.max(0, Number(mrp) || 0);
    if (minQty !== undefined) product.minQty = Math.max(1, Number(minQty) || 1);
    if (specs !== undefined) product.specs = String(specs).trim();
    if (isActive !== undefined) product.isActive = Boolean(isActive);
    if (image !== undefined) {
      product.image = image
        ? await uploadImageToR2({ dataUrl: image, folder: 'store-products', fileNameHint: product.name })
        : '';
    }
    await product.save();
    res.json({ success: true, product });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/superadmin/store-products/:id
exports.deleteStoreProduct = async (req, res, next) => {
  try {
    const deleted = await StoreProduct.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Store product not found' });
    res.json({ success: true, message: 'Store product deleted' });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/store-categories
exports.listStoreCategories = async (req, res, next) => {
  try {
    await ensureStoreCategoriesSeeded();
    const categories = await StoreCategory.find().sort({ createdAt: 1 }).lean();
    res.json({ success: true, categories });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/superadmin/store-categories
exports.createStoreCategory = async (req, res, next) => {
  try {
    const { name, image = '/store/tag-hang.jpg' } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Category name is required' });
    }
    const storedImage = image
      ? await uploadImageToR2({ dataUrl: image, folder: 'store-categories', fileNameHint: name })
      : '/store/tag-hang.jpg';
    const category = await StoreCategory.create({
      name: String(name).trim(),
      image: storedImage,
      isActive: true,
    });
    res.status(201).json({ success: true, category });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/superadmin/store-categories/:id
exports.updateStoreCategory = async (req, res, next) => {
  try {
    const category = await StoreCategory.findById(req.params.id);
    if (!category) return res.status(404).json({ success: false, message: 'Store category not found' });

    const oldName = category.name;
    const { name, image } = req.body;
    if (name !== undefined && String(name).trim()) {
      category.name = String(name).trim();
    }
    if (image !== undefined) {
      category.image = image
        ? await uploadImageToR2({ dataUrl: image, folder: 'store-categories', fileNameHint: category.name })
        : '/store/tag-hang.jpg';
    }
    await category.save();

    if (oldName !== category.name) {
      await StoreProduct.updateMany({ category: oldName }, { category: category.name });
    }
    res.json({ success: true, category });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/superadmin/store-categories/:id
exports.deleteStoreCategory = async (req, res, next) => {
  try {
    const deleted = await StoreCategory.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Store category not found' });
    res.json({ success: true, message: 'Store category deleted' });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/superadmin/clients/:id/analytics
exports.getClientAnalytics = async (req, res, next) => {
  try {
    const clientId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(clientId)) {
      return res.status(400).json({ success: false, message: 'Invalid client ID' });
    }
    const objId = new mongoose.Types.ObjectId(clientId);

    const [
      scanSessionsCount,
      totalTagsScanned,
      productsCount,
      totalTagsCount,
      activeTagsCount,
      invoicesAgg,
      printJobsCount,
      stockInCount,
      stockOutCount,
      recentSessions,
      recentActivity,
      loginHistory,
      clientUsers,
      products,
      recentTags,
      recentInvoices,
    ] = await Promise.all([
      ScanSession.countDocuments({ clientId: objId }),
      ScanRecord.countDocuments({ clientId: objId }),
      Product.countDocuments({ clientId: objId, status: 'active' }),
      RfidTag.countDocuments({ clientId: objId }),
      RfidTag.countDocuments({ clientId: objId, status: 'active' }),
      Invoice.aggregate([
        { $match: { clientId: objId } },
        { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: '$grandTotal' } } },
      ]),
      PrintJob.countDocuments({ clientId: objId }),
      InventoryTransaction.aggregate([
        { $match: { clientId: objId, transactionType: 'stock_in' } },
        { $group: { _id: null, qty: { $sum: '$quantity' } } },
      ]),
      InventoryTransaction.aggregate([
        { $match: { clientId: objId, transactionType: { $in: ['sale', 'stock_out'] } } },
        { $group: { _id: null, qty: { $sum: '$quantity' } } },
      ]),
      ScanSession.find({ clientId: objId }).sort({ createdAt: -1 }).limit(10).lean(),
      AuditLog.find({ clientId: objId })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('userId', 'name role')
        .lean(),
      AuditLog.find({ clientId: objId, action: { $in: ['LOGIN', 'LOGOUT'] } })
        .sort({ createdAt: -1 })
        .limit(30)
        .populate('userId', 'name email role')
        .lean(),
      User.find({ clientId: objId }).select('name email role lastLoginAt').lean(),
      Product.find({ clientId: objId, status: 'active' })
        .populate('categoryId', 'categoryName')
        .populate('subCategoryId', 'categoryName')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      RfidTag.find({ clientId: objId })
        .populate('productId', 'productName SKU')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      Invoice.find({ clientId: objId })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
    ]);

    const lastLoginAt =
      loginHistory.find((l) => l.action === 'LOGIN')?.createdAt ||
      clientUsers.map((u) => u.lastLoginAt).filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0] ||
      null;

    res.json({
      success: true,
      analytics: {
        scanSessionsCount,
        totalTagsScanned,
        productsCount,
        totalTagsCount,
        activeTagsCount,
        billsCount: invoicesAgg[0]?.count || 0,
        totalRevenue: invoicesAgg[0]?.revenue || 0,
        printJobsCount,
        stockInCount: stockInCount[0]?.qty || 0,
        stockOutCount: stockOutCount[0]?.qty || 0,
        recentSessions,
        recentActivity,
        loginHistory,
        lastLoginAt,
        products,
        recentTags,
        recentInvoices,
      },
    });
  } catch (error) {
    next(error);
  }
};
