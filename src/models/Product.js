const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      required: true,
      index: true,
    },
    productName: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
    },
    SKU: {
      type: String,
      required: [true, 'SKU is required'],
      trim: true,
    },
    productCode: {
      type: String,
      trim: true,
      default: '',
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    subCategoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    costPrice: {
      type: Number,
      min: 0,
      default: 0,
    },
    sellingPrice: {
      type: Number,
      min: 0,
      default: 0,
    },
    totalQuantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    soldQuantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    returnedQuantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    damagedQuantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    missingQuantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    lowStockThreshold: {
      type: Number,
      min: 0,
      default: 10,
    },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      default: null,
    },
    rackLocation: {
      type: String,
      trim: true,
      default: '',
    },
    floor: {
      type: String,
      trim: true,
      default: '',
    },
    locker: {
      type: String,
      trim: true,
      default: '',
    },
    image: {
      type: String,
      default: '',
    },
    tagType: {
      type: String,
      enum: ['Passive UHF', 'HF', 'LF', 'Active', 'Semi-passive'],
      default: 'Passive UHF',
    },
    status: {
      type: String,
      enum: ['active', 'archived'],
      default: 'active',
      index: true,
    },
  },
  { timestamps: true }
);

productSchema.index({ clientId: 1, SKU: 1 }, { unique: true });
productSchema.index({ clientId: 1, productName: 'text', SKU: 'text', productCode: 'text' });

module.exports = mongoose.model('Product', productSchema);
