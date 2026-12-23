const mongoose = require('mongoose');

const printJobSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    printerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Printer',
      required: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    rfidTagId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RfidTag',
      default: null,
    },
    EPC: {
      type: String,
      required: true,
      uppercase: true,
    },
    labelFormat: {
      type: String,
      required: true,
      default: '50x25mm',
    },
    zplCommand: {
      type: String,
      default: '',
    },
    encodeVerified: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['queued', 'encoding', 'printing', 'completed', 'failed', 'retrying'],
      default: 'queued',
      index: true,
    },
    errorMessage: {
      type: String,
      default: '',
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    printedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PrintJob', printJobSchema);
