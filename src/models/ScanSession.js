const mongoose = require('mongoose');

const scanSessionSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    readerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Reader',
      required: true,
    },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      default: null,
    },
    sessionType: {
      type: String,
      enum: ['verification', 'morning_check', 'evening_check', 'stock_in', 'stock_out', 'quick_scan'],
      default: 'verification',
    },
    startedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    totalTagsRead: {
      type: Number,
      default: 0,
    },
    uniqueTagsCount: {
      type: Number,
      default: 0,
    },
    unknownTagsCount: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['active', 'completed', 'cancelled'],
      default: 'active',
      index: true,
    },
    notes: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ScanSession', scanSessionSchema);
