const mongoose = require('mongoose');

const readerSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    readerName: {
      type: String,
      required: [true, 'Reader name is required'],
      trim: true,
    },
    manufacturer: {
      type: String,
      trim: true,
      default: 'Impinj',
    },
    model: {
      type: String,
      trim: true,
      default: 'R700',
    },
    serialNumber: {
      type: String,
      required: [true, 'Serial number is required'],
      trim: true,
    },
    readerType: {
      type: String,
      enum: ['Handheld', 'Fixed', 'Desktop'],
      default: 'Handheld',
    },
    connectionType: {
      type: String,
      enum: ['USB', 'Serial', 'TCP/IP', 'LLRP', 'Bluetooth', 'SDK'],
      default: 'TCP/IP',
    },
    connectionConfig: {
      host: { type: String, default: '' },
      port: { type: Number, default: 5084 },
      comPort: { type: String, default: '' },
      baudRate: { type: Number, default: 115200 },
      antennaCount: { type: Number, default: 1 },
      region: { type: String, default: 'FCC' },
    },
    status: {
      type: String,
      enum: ['connected', 'disconnected', 'error'],
      default: 'disconnected',
    },
    lastConnectedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

readerSchema.index({ clientId: 1, serialNumber: 1 }, { unique: true });

module.exports = mongoose.model('Reader', readerSchema);
