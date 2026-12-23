const Notification = require('../models/Notification');

const createNotification = async ({ clientId = null, userId = null, type, title, message, entityId = null }) => {
  try {
    return await Notification.create({
      clientId,
      userId,
      type,
      title,
      message,
      entityId,
    });
  } catch (err) {
    console.error('Notification write failed:', err.message);
    return null;
  }
};

module.exports = { createNotification };
