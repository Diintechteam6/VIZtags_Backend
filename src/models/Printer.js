const mongoose = require('mongoose');

const printerSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    printerName: {
      type: String,
      required: [true, 'Printer name is required'],
      trim: true,
    },
    manufacturer: {
      type: String,
      trim: true,
      default: 'Zebra',
    },
    model: {
      type: String,
      trim: true,
      default: 'ZD621R',
    },
    connectionType: {
      type: String,
      enum: ['USB', 'Ethernet', 'Wi-Fi', 'Bluetooth', 'SDK'],
      default: 'Ethernet',
    },
    connectionConfig: {
      host: { type: String, default: '' },
      port: { type: Number, default: 9100 },
      driverName: { type: String, default: 'ZPL-RFID' },
    },
    supportedFormats: {
      type: [String],
      default: ['50x25mm', '75x50mm', '100x50mm', 'Jewellery-Flag'],
    },
    status: {
      type: String,
      enum: ['online', 'offline', 'error'],
      default: 'online',
    },
    lastUsedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Printer', printerSchema);
