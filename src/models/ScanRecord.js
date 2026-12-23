const mongoose = require('mongoose');

const scanRecordSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    sessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ScanSession',
      required: true,
      index: true,
    },
    EPC: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
    },
    readerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Reader',
      required: true,
    },
    antennaId: {
      type: String,
      default: null,
    },
    rssi: {
      type: Number,
      default: null,
    },
    isUnknown: {
      type: Boolean,
      default: false,
    },
    readCount: {
      type: Number,
      default: 1,
    },
    firstReadAt: {
      type: Date,
      default: Date.now,
    },
    lastReadAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

scanRecordSchema.index({ sessionId: 1, EPC: 1 }, { unique: true });

module.exports = mongoose.model('ScanRecord', scanRecordSchema);
