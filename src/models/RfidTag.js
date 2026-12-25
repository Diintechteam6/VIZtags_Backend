const mongoose = require('mongoose');

const rfidTagSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
      index: true,
    },
    EPC: {
      type: String,
      required: [true, 'EPC identifier is required'],
      uppercase: true,
      trim: true,
    },
    tagType: {
      type: String,
      enum: ['Passive UHF', 'HF', 'LF', 'Active', 'Semi-passive'],
      default: 'Passive UHF',
    },
    status: {
      type: String,
      enum: ['available', 'active', 'replaced', 'damaged', 'missing', 'retired'],
      default: 'available',
      index: true,
    },
    assignedAt: {
      type: Date,
      default: null,
    },
    replacedAt: {
      type: Date,
      default: null,
    },
    replacedByTagId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RfidTag',
      default: null,
    },
    replacesTagId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RfidTag',
      default: null,
    },
    replacementReason: {
      type: String,
      trim: true,
      default: '',
    },
    history: [
      {
        action: String,
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
        performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        notes: String,
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

// Prevent duplicate active EPC assignments across the system
rfidTagSchema.index(
  { EPC: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'active' },
  }
);
rfidTagSchema.index({ clientId: 1, EPC: 1 });

module.exports = mongoose.model('RfidTag', rfidTagSchema);
