const mongoose = require('mongoose');

const clientSchema = new mongoose.Schema(
  {
    businessName: {
      type: String,
      required: [true, 'Business name is required'],
      trim: true,
    },
    ownerName: {
      type: String,
      required: [true, 'Owner name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Business email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    gstNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    panNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    logo: {
      type: String,
      trim: true,
      default: '',
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    city: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    state: {
      type: String,
      trim: true,
      default: '',
    },
    businessType: {
      type: String,
      trim: true,
      default: 'Retail & General Store',
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    assignedAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    multiLocationEnabled: {
      type: Boolean,
      default: false,
    },
    settings: {
      duplicateReadWindowMs: { type: Number, default: 5000 },
      lowStockThreshold: { type: Number, default: 10 },
      defaultTagType: { type: String, default: 'Passive UHF' },
      defaultLabelFormat: { type: String, default: '50x25mm' },
      currency: { type: String, default: 'INR' },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Client', clientSchema);
