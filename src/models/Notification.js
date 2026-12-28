const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      default: null,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    type: {
      type: String,
      enum: ['low_stock', 'print_failure', 'reader_issue', 'discrepancy', 'system', 'announcement', 'support_request', 'store_order'],
      required: true,
    },
    targetRole: {
      type: String,
      enum: ['superadmin', 'admin', 'client'],
      default: 'client',
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    senderName: {
      type: String,
      default: '',
    },
    senderRole: {
      type: String,
      default: '',
    },
    title: {
      type: String,
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    entityId: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    ticketId: {
      type: String,
      default: '',
      index: true,
    },
    ticketStatus: {
      type: String,
      enum: ['submitted', 'accepted', 'in_progress', 'resolved', 'rejected'],
      default: 'submitted',
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    inProgressAt: {
      type: Date,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    resolutionNote: {
      type: String,
      default: '',
    },
    ticketHistory: {
      type: [
        {
          status: { type: String, required: true },
          title: { type: String, required: true },
          note: { type: String, default: '' },
          timestamp: { type: Date, default: Date.now },
          updatedByName: { type: String, default: '' },
        },
      ],
      default: [],
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model('Notification', notificationSchema);
