const mongoose = require('mongoose');

const locationSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    locationName: {
      type: String,
      required: [true, 'Location name is required'],
      trim: true,
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    locationType: {
      type: String,
      enum: ['store', 'warehouse', 'showroom', 'other'],
      default: 'store',
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Location', locationSchema);
