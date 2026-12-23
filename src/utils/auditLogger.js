const AuditLog = require('../models/AuditLog');

const logAudit = async ({ clientId = null, userId, action, module, entityId = null, details = {} }) => {
  try {
    await AuditLog.create({
      clientId,
      userId,
      action,
      module,
      entityId,
      details,
    });
  } catch (err) {
    console.error('AuditLog write failed:', err.message);
  }
};

module.exports = { logAudit };
