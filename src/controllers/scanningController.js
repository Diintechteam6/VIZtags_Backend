const Reader = require('../models/Reader');
const ScanSession = require('../models/ScanSession');
const ScanRecord = require('../models/ScanRecord');
const RfidTag = require('../models/RfidTag');
const Client = require('../models/Client');
const { testReaderConnection } = require('../services/hardwareService');
const { logAudit } = require('../utils/auditLogger');
const { createNotification } = require('../utils/notificationHelper');

// GET /api/v1/readers
exports.getReaders = async (req, res, next) => {
  try {
    const readers = await Reader.find({ clientId: req.clientId }).sort({ createdAt: -1 });
    res.json({ success: true, readers });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/readers
exports.registerReader = async (req, res, next) => {
  try {
    const {
      readerName,
      manufacturer,
      model,
      serialNumber,
      readerType,
      connectionType,
      connectionConfig,
    } = req.body;

    if (!readerName || !serialNumber) {
      return res.status(400).json({ success: false, message: 'readerName and serialNumber are required' });
    }

    const reader = await Reader.create({
      clientId: req.clientId,
      readerName,
      manufacturer,
      model,
      serialNumber,
      readerType,
      connectionType,
      connectionConfig,
      status: 'disconnected',
    });

    const probe = await testReaderConnection(reader);
    reader.status = probe.connected ? 'connected' : 'disconnected';
    if (probe.connected) reader.lastConnectedAt = new Date();
    await reader.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'REGISTER_READER',
      module: 'scanning',
      entityId: reader._id,
      details: { readerName, serialNumber, connectionType },
    });

    res.status(201).json({ success: true, reader, connectionProbe: probe });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/v1/readers/:id
exports.updateReader = async (req, res, next) => {
  try {
    const reader = await Reader.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!reader) {
      return res.status(404).json({ success: false, message: 'Reader not found' });
    }
    Object.assign(reader, req.body);
    if (req.body.testConnection) {
      const probe = await testReaderConnection(reader);
      reader.status = probe.connected ? 'connected' : 'error';
      if (probe.connected) reader.lastConnectedAt = new Date();
      else {
        await createNotification({
          clientId: req.clientId,
          type: 'reader_issue',
          title: 'RFID Reader Connection Failed',
          message: `Reader "${reader.readerName}" (${reader.serialNumber}): ${probe.message}`,
          entityId: reader._id,
        });
      }
    }
    await reader.save();
    res.json({ success: true, reader });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/scan-sessions
exports.startScanSession = async (req, res, next) => {
  try {
    const { readerId, sessionType = 'verification', locationId, notes } = req.body;
    if (!readerId) {
      return res.status(400).json({ success: false, message: 'readerId is required' });
    }

    const reader = await Reader.findOne({ _id: readerId, clientId: req.clientId });
    if (!reader) {
      return res.status(404).json({ success: false, message: 'RFID Reader not found' });
    }

    const probe = await testReaderConnection(reader);
    reader.status = probe.connected ? 'connected' : 'error';
    if (probe.connected) reader.lastConnectedAt = new Date();
    await reader.save();

    const session = await ScanSession.create({
      clientId: req.clientId,
      readerId: reader._id,
      locationId: locationId || null,
      sessionType,
      startedBy: req.user._id,
      status: 'active',
      notes: notes || '',
    });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'START_SCAN_SESSION',
      module: 'scanning',
      entityId: session._id,
      details: { readerName: reader.readerName, sessionType },
    });

    res.status(201).json({ success: true, session, readerStatus: probe });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/scan-sessions/:id/records
// Accepts { reads: [{ EPC, antennaId, rssi }] } or { EPC, antennaId, rssi }
exports.submitScanRecords = async (req, res, next) => {
  try {
    const session = await ScanSession.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!session) {
      return res.status(404).json({ success: false, message: 'Scan session not found' });
    }
    if (session.status !== 'active') {
      return res.status(400).json({ success: false, message: 'Scan session is already completed' });
    }

    const client = await Client.findById(req.clientId);
    const duplicateWindowMs = client?.settings?.duplicateReadWindowMs ?? 5000;

    const rawReads = Array.isArray(req.body.reads)
      ? req.body.reads
      : req.body.EPC
      ? [{ EPC: req.body.EPC, antennaId: req.body.antennaId, rssi: req.body.rssi }]
      : [];

    if (rawReads.length === 0) {
      return res.status(400).json({ success: false, message: 'No RFID tag reads provided' });
    }

    const now = new Date();
    const processed = [];
    let filteredDuplicates = 0;

    for (const item of rawReads) {
      if (!item.EPC) continue;
      const epc = String(item.EPC).trim().toUpperCase();

      // Identify matching product for this client via RFID tag (active or disabled/damaged)
      const tag = await RfidTag.findOne({
        clientId: req.clientId,
        EPC: epc,
      });

      const existingRecord = await ScanRecord.findOne({ sessionId: session._id, EPC: epc });

      if (existingRecord) {
        const elapsed = now.getTime() - new Date(existingRecord.lastReadAt).getTime();
        if (elapsed < duplicateWindowMs) {
          filteredDuplicates += 1;
          existingRecord.lastReadAt = now;
          await existingRecord.save();
          continue;
        }
        existingRecord.readCount += 1;
        existingRecord.lastReadAt = now;
        if (item.rssi !== undefined) existingRecord.rssi = item.rssi;
        await existingRecord.save();
        processed.push(existingRecord);
      } else {
        const created = await ScanRecord.create({
          clientId: req.clientId,
          sessionId: session._id,
          EPC: epc,
          productId: tag ? tag.productId : null,
          readerId: session.readerId,
          antennaId: item.antennaId || null,
          rssi: item.rssi || null,
          isUnknown: !tag,
          readCount: 1,
          firstReadAt: now,
          lastReadAt: now,
        });
        processed.push(created);
      }
    }

    // Recompute session summary counts
    const allRecords = await ScanRecord.find({ sessionId: session._id });
    session.uniqueTagsCount = allRecords.length;
    session.totalTagsRead = allRecords.reduce((sum, r) => sum + r.readCount, 0);
    session.unknownTagsCount = allRecords.filter((r) => r.isUnknown).length;
    await session.save();

    const populatedRecords = await ScanRecord.find({ sessionId: session._id })
      .populate('productId', 'productName SKU totalQuantity sellingPrice rackLocation floor locker')
      .sort({ lastReadAt: -1 })
      .lean();

    const recEpcs = populatedRecords.map((r) => r.EPC);
    const matchedTags = await RfidTag.find({ clientId: req.clientId, EPC: { $in: recEpcs } })
      .select('EPC status')
      .lean();
    const tagStatusMap = new Map(matchedTags.map((t) => [t.EPC, t.status]));
    const enrichedRecords = populatedRecords.map((r) => ({
      ...r,
      tagStatus: tagStatusMap.get(r.EPC) || null,
    }));

    res.json({
      success: true,
      filteredDuplicates,
      session,
      records: enrichedRecords,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/scan-sessions/:id/complete
exports.completeScanSession = async (req, res, next) => {
  try {
    const session = await ScanSession.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!session) {
      return res.status(404).json({ success: false, message: 'Scan session not found' });
    }

    session.status = 'completed';
    session.endedAt = new Date();
    await session.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'COMPLETE_SCAN_SESSION',
      module: 'scanning',
      entityId: session._id,
      details: {
        uniqueTagsCount: session.uniqueTagsCount,
        totalTagsRead: session.totalTagsRead,
        unknownTagsCount: session.unknownTagsCount,
      },
    });

    res.json({ success: true, session });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/scan-sessions
exports.getScanSessions = async (req, res, next) => {
  try {
    const sessions = await ScanSession.find({ clientId: req.clientId })
      .populate('readerId', 'readerName model serialNumber')
      .populate('startedBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const sessionIds = sessions.map((s) => s._id);
    const records = await ScanRecord.find({
      clientId: req.clientId,
      sessionId: { $in: sessionIds },
      productId: { $ne: null },
    })
      .select('sessionId productId')
      .populate('productId', 'productName')
      .lean();

    const prodMap = new Map();
    records.forEach((r) => {
      const sid = String(r.sessionId);
      const name = r.productId?.productName;
      if (!name) return;
      if (!prodMap.has(sid)) prodMap.set(sid, new Set());
      prodMap.get(sid).add(name);
    });

    const enriched = sessions.map((s) => ({
      ...s,
      productNames: Array.from(prodMap.get(String(s._id)) || []),
    }));

    res.json({ success: true, sessions: enriched });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/scan-sessions/:id
exports.getScanSessionById = async (req, res, next) => {
  try {
    const session = await ScanSession.findOne({ _id: req.params.id, clientId: req.clientId })
      .populate('readerId', 'readerName model serialNumber')
      .populate('startedBy', 'name email');

    if (!session) {
      return res.status(404).json({ success: false, message: 'Scan session not found' });
    }

    const records = await ScanRecord.find({ sessionId: session._id })
      .populate('productId', 'productName SKU totalQuantity sellingPrice rackLocation floor locker')
      .sort({ lastReadAt: -1 })
      .lean();

    const recEpcs = records.map((r) => r.EPC);
    const matchedTags = await RfidTag.find({ clientId: req.clientId, EPC: { $in: recEpcs } })
      .select('EPC status')
      .lean();
    const tagStatusMap = new Map(matchedTags.map((t) => [t.EPC, t.status]));
    const enrichedRecords = records.map((r) => ({
      ...r,
      tagStatus: tagStatusMap.get(r.EPC) || null,
    }));

    res.json({ success: true, session, records: enrichedRecords });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/readers/:id
exports.deleteReader = async (req, res, next) => {
  try {
    const reader = await Reader.findOneAndDelete({ _id: req.params.id, clientId: req.clientId });
    if (!reader) {
      return res.status(404).json({ success: false, message: 'RFID Reader not found' });
    }
    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'DELETE_READER',
      module: 'scanning',
      entityId: reader._id,
      details: { readerName: reader.readerName, serialNumber: reader.serialNumber },
    });
    res.json({ success: true, message: 'RFID Reader deleted' });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/scan-sessions/:id
exports.deleteScanSession = async (req, res, next) => {
  try {
    const session = await ScanSession.findOneAndDelete({ _id: req.params.id, clientId: req.clientId });
    if (!session) {
      return res.status(404).json({ success: false, message: 'Scan session not found' });
    }
    await ScanRecord.deleteMany({ sessionId: session._id, clientId: req.clientId });
    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'DELETE_SCAN_SESSION',
      module: 'scanning',
      entityId: session._id,
      details: { sessionType: session.sessionType },
    });
    res.json({ success: true, message: 'Scan session deleted' });
  } catch (error) {
    next(error);
  }
};
