const RfidTag = require('../models/RfidTag');
const Product = require('../models/Product');
const PlatformSettings = require('../models/PlatformSettings');
const { generateEpcHex } = require('../services/hardwareService');
const { logAudit } = require('../utils/auditLogger');

// POST /api/v1/rfid-tags/generate
exports.generateTags = async (req, res, next) => {
  try {
    const { count = 1, tagType = 'Passive UHF', prefix } = req.body;
    const qty = Math.min(Math.max(Number(count) || 1, 1), 100);

    const settings = await PlatformSettings.findOne();
    const epcPrefix = prefix || settings?.systemPreferences?.epcPrefix || 'E280';

    const generated = [];
    for (let i = 0; i < qty; i++) {
      let epc;
      let exists = true;
      while (exists) {
        epc = generateEpcHex(epcPrefix);
        exists = await RfidTag.exists({ EPC: epc, status: { $in: ['available', 'active'] } });
      }
      const tag = await RfidTag.create({
        clientId: req.clientId,
        EPC: epc,
        tagType,
        status: 'available',
        history: [
          {
            action: 'GENERATED',
            performedBy: req.user._id,
            notes: `Generated ${tagType} EPC`,
          },
        ],
      });
      generated.push(tag);
    }

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'GENERATE_RFID_TAGS',
      module: 'rfidTags',
      details: { count: generated.length, tagType },
    });

    res.status(201).json({ success: true, tags: generated });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/rfid-tags/assign
exports.assignTag = async (req, res, next) => {
  try {
    const { productId, EPC, tagId, tagType = 'Passive UHF' } = req.body;
    if (!productId || (!EPC && !tagId)) {
      return res.status(400).json({
        success: false,
        message: 'productId and either EPC or tagId are required',
      });
    }

    const product = await Product.findOne({ _id: productId, clientId: req.clientId });
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found for this client' });
    }

    let tag;
    if (tagId) {
      tag = await RfidTag.findOne({ _id: tagId, clientId: req.clientId });
      if (!tag) {
        return res.status(404).json({ success: false, message: 'RFID Tag not found' });
      }
      if (tag.status === 'active') {
        return res.status(409).json({
          success: false,
          message: `RFID Tag ${tag.EPC} is already actively assigned to a product`,
        });
      }
    } else {
      const normalizedEpc = EPC.trim().toUpperCase();
      // Prevent duplicate active assignments across any product
      const existingActive = await RfidTag.findOne({ EPC: normalizedEpc, status: 'active' });
      if (existingActive) {
        return res.status(409).json({
          success: false,
          message: `EPC ${normalizedEpc} is already actively assigned to another product`,
        });
      }

      tag = await RfidTag.findOne({ clientId: req.clientId, EPC: normalizedEpc, status: 'available' });
      if (!tag) {
        tag = new RfidTag({
          clientId: req.clientId,
          EPC: normalizedEpc,
          tagType,
        });
      }
    }

    tag.productId = product._id;
    tag.status = 'active';
    tag.assignedAt = new Date();
    tag.history.push({
      action: 'ASSIGNED',
      productId: product._id,
      performedBy: req.user._id,
      notes: `Assigned to ${product.productName} (${product.SKU})`,
    });

    await tag.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'ASSIGN_RFID_TAG',
      module: 'rfidTags',
      entityId: tag._id,
      details: { EPC: tag.EPC, productId: product._id, SKU: product.SKU },
    });

    const populated = await RfidTag.findById(tag._id).populate('productId', 'productName SKU');
    res.status(201).json({ success: true, tag: populated });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/rfid-tags
exports.getTags = async (req, res, next) => {
  try {
    const { status, productId, search, page, limit } = req.query;
    const filter = { clientId: req.clientId };
    if (status && status !== 'all') filter.status = status;
    if (productId) filter.productId = productId;
    if (search) filter.EPC = { $regex: search.trim(), $options: 'i' };

    const query = RfidTag.find(filter)
      .populate('productId', 'productName SKU totalQuantity sellingPrice rackLocation floor locker image')
      .sort({ createdAt: -1 });

    if (page && limit) {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const [tags, total] = await Promise.all([
        query.skip((pageNum - 1) * limitNum).limit(limitNum),
        RfidTag.countDocuments(filter),
      ]);
      return res.json({
        success: true,
        tags,
        total,
        page: pageNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
      });
    }

    const tags = await query;
    res.json({ success: true, tags, total: tags.length, page: 1, totalPages: 1 });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/rfid-tags/lookup?epc=...
exports.lookupByEpc = async (req, res, next) => {
  try {
    const epc = (req.query.epc || '').trim().toUpperCase();
    if (!epc) {
      return res.status(400).json({ success: false, message: 'epc query parameter is required' });
    }
    const tag = await RfidTag.findOne({ clientId: req.clientId, EPC: epc })
      .populate('productId', 'productName SKU sellingPrice totalQuantity rackLocation floor locker image');
    if (!tag) {
      return res.status(404).json({ success: false, message: `RFID Tag ${epc} not found in your store` });
    }
    res.json({ success: true, tag });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/rfid-tags/:id
exports.getTagById = async (req, res, next) => {
  try {
    const tag = await RfidTag.findOne({ _id: req.params.id, clientId: req.clientId })
      .populate('productId', 'productName SKU')
      .populate('replacedByTagId', 'EPC status')
      .populate('replacesTagId', 'EPC status');

    if (!tag) {
      return res.status(404).json({ success: false, message: 'RFID Tag not found' });
    }

    res.json({ success: true, tag });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/rfid-tags/:id/replace
exports.replaceTag = async (req, res, next) => {
  try {
    const { newEPC, reason = 'Tag damaged or replaced' } = req.body;
    const oldTag = await RfidTag.findOne({ _id: req.params.id, clientId: req.clientId });

    if (!oldTag) {
      return res.status(404).json({ success: false, message: 'Original RFID Tag not found' });
    }
    if (oldTag.status !== 'active') {
      return res.status(400).json({ success: false, message: 'Only active tags can be replaced' });
    }

    const targetEpc = newEPC ? newEPC.trim().toUpperCase() : generateEpcHex();
    const duplicateActive = await RfidTag.findOne({ EPC: targetEpc, status: 'active' });
    if (duplicateActive) {
      return res.status(409).json({
        success: false,
        message: `Replacement EPC ${targetEpc} is already active on another product`,
      });
    }

    // Create or reuse available tag for replacement
    let newTag = await RfidTag.findOne({ clientId: req.clientId, EPC: targetEpc, status: 'available' });
    if (!newTag) {
      newTag = new RfidTag({
        clientId: req.clientId,
        EPC: targetEpc,
        tagType: oldTag.tagType,
      });
    }

    newTag.productId = oldTag.productId;
    newTag.status = 'active';
    newTag.assignedAt = new Date();
    newTag.replacesTagId = oldTag._id;
    newTag.history.push({
      action: 'ASSIGNED_BY_REPLACEMENT',
      productId: oldTag.productId,
      performedBy: req.user._id,
      notes: `Replaced tag ${oldTag.EPC}. Reason: ${reason}`,
    });
    await newTag.save();

    // Preserve historical record on old tag
    oldTag.status = 'replaced';
    oldTag.replacedAt = new Date();
    oldTag.replacedByTagId = newTag._id;
    oldTag.replacementReason = reason;
    oldTag.history.push({
      action: 'REPLACED',
      productId: oldTag.productId,
      performedBy: req.user._id,
      notes: `Replaced by ${newTag.EPC}. Reason: ${reason}`,
    });
    await oldTag.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'REPLACE_RFID_TAG',
      module: 'rfidTags',
      entityId: newTag._id,
      details: { oldEPC: oldTag.EPC, newEPC: newTag.EPC, reason },
    });

    const populatedNew = await RfidTag.findById(newTag._id).populate('productId', 'productName SKU');
    res.json({ success: true, oldTag, newTag: populatedNew });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/rfid-tags/:id/history
exports.getTagHistory = async (req, res, next) => {
  try {
    const tag = await RfidTag.findOne({ _id: req.params.id, clientId: req.clientId })
      .populate('history.productId', 'productName SKU')
      .populate('history.performedBy', 'name email');

    if (!tag) {
      return res.status(404).json({ success: false, message: 'RFID Tag not found' });
    }

    res.json({ success: true, EPC: tag.EPC, status: tag.status, history: tag.history });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/rfid-tags/:id/status
exports.updateTagStatus = async (req, res, next) => {
  try {
    const { status, notes = '' } = req.body;
    const allowed = ['available', 'active', 'damaged', 'missing', 'retired'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid tag status' });
    }

    const tag = await RfidTag.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!tag) {
      return res.status(404).json({ success: false, message: 'RFID Tag not found' });
    }

    const prevStatus = tag.status;
    tag.status = status;
    if (status === 'available') {
      tag.productId = null;
      tag.assignedAt = null;
    }
    tag.history.push({
      action: `STATUS_${status.toUpperCase()}`,
      productId: tag.productId,
      performedBy: req.user._id,
      notes: notes || `Status changed from ${prevStatus} to ${status}`,
    });
    await tag.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'UPDATE_RFID_TAG_STATUS',
      module: 'rfidTags',
      entityId: tag._id,
      details: { EPC: tag.EPC, prevStatus, status },
    });

    const populated = await RfidTag.findById(tag._id).populate('productId', 'productName SKU totalQuantity sellingPrice');
    res.json({ success: true, tag: populated });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/rfid-tags/:id
exports.deleteTag = async (req, res, next) => {
  try {
    const tag = await RfidTag.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!tag) {
      return res.status(404).json({ success: false, message: 'RFID Tag not found' });
    }
    await RfidTag.deleteOne({ _id: tag._id, clientId: req.clientId });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'DELETE_RFID_TAG',
      module: 'rfidTags',
      entityId: tag._id,
      details: { EPC: tag.EPC, status: tag.status },
    });

    res.json({ success: true, message: 'RFID Tag deleted' });
  } catch (error) {
    next(error);
  }
};
