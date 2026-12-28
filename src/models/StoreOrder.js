const mongoose = require('mongoose');

const storeOrderItemSchema = new mongoose.Schema(
  {
    itemId: { type: String, required: true },
    name: { type: String, required: true },
    category: { type: String, required: true },
    unitLabel: { type: String, default: '' },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    subtotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const storeOrderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    orderedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    businessName: { type: String, default: '' },
    phone: { type: String, default: '' },
    deliveryAddress: { type: String, required: true },
    notes: { type: String, default: '' },
    items: [storeOrderItemSchema],
    subtotal: { type: Number, default: 0, min: 0 },
    gstPercent: { type: Number, default: 18, min: 0 },
    gstAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ['COD', 'UPI', 'Net Banking'],
      default: 'COD',
    },
    paymentDetails: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'completed', 'confirmed', 'shipped', 'delivered', 'cancelled'],
      default: 'pending',
    },
    adminNote: { type: String, default: '' },
    processedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    processedAt: { type: Date, default: null },
    acceptedAt: { type: Date, default: null },
    shippedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    estimatedDelivery: { type: Date, default: null },
    courierName: { type: String, default: '' },
    trackingNumber: { type: String, default: '' },
    trackingHistory: [
      {
        status: { type: String, required: true },
        title: { type: String, required: true },
        note: { type: String, default: '' },
        timestamp: { type: Date, default: Date.now },
        updatedByName: { type: String, default: '' },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('StoreOrder', storeOrderSchema);
