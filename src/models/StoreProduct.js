const mongoose = require('mongoose');

const storeProductSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      default: 'RFID Tags',
    },
    unitLabel: {
      type: String,
      trim: true,
      default: '1 Unit',
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    mrp: {
      type: Number,
      min: 0,
      default: 0,
    },
    minQty: {
      type: Number,
      min: 1,
      default: 1,
    },
    specs: {
      type: String,
      trim: true,
      default: '',
    },
    image: {
      type: String,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('StoreProduct', storeProductSchema);
