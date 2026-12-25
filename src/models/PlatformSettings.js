const mongoose = require('mongoose');

const platformSettingsSchema = new mongoose.Schema(
  {
    platformName: {
      type: String,
      default: 'VizTags RFID Inventory Platform',
    },
    defaultDuplicateReadWindowMs: {
      type: Number,
      default: 5000,
    },
    defaultLowStockThreshold: {
      type: Number,
      default: 10,
    },
    enableMultiLocationByDefault: {
      type: Boolean,
      default: false,
    },
    rolePermissions: {
      adminCanManageProducts: { type: Boolean, default: true },
      adminCanManageRfid: { type: Boolean, default: true },
      adminCanPrintLabels: { type: Boolean, default: true },
      adminCanScan: { type: Boolean, default: true },
      adminCanManageInventory: { type: Boolean, default: true },
      clientCanManageLocations: { type: Boolean, default: true },
    },
    systemPreferences: {
      epcPrefix: { type: String, default: 'E280' },
      requireEncodeVerification: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PlatformSettings', platformSettingsSchema);
