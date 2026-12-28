const Product = require('../models/Product');
const RfidTag = require('../models/RfidTag');
const InventoryTransaction = require('../models/InventoryTransaction');
const { generateEpcHex } = require('../services/hardwareService');
const { uploadImageToR2 } = require('../services/r2Storage');
const { logAudit } = require('../utils/auditLogger');

// POST /api/v1/products
exports.createProduct = async (req, res, next) => {
  try {
    const {
      productName,
      SKU,
      productCode,
      categoryId,
      subCategoryId,
      description,
      costPrice,
      sellingPrice,
      totalQuantity = 0,
      lowStockThreshold = 10,
      locationId,
      rackLocation = '',
      floor = '',
      locker = '',
      image = '',
      tagType = 'Passive UHF',
      autoGenerateTag = true,
    } = req.body;

    if (!productName || !SKU) {
      return res.status(400).json({ success: false, message: 'productName and SKU are required' });
    }

    const storedImage = image
      ? await uploadImageToR2({ dataUrl: image, folder: `products/${req.clientId}`, fileNameHint: SKU })
      : '';

    const product = await Product.create({
      clientId: req.clientId,
      productName,
      SKU,
      productCode,
      categoryId: categoryId || null,
      subCategoryId: subCategoryId || null,
      description,
      costPrice: costPrice || 0,
      sellingPrice: sellingPrice || 0,
      totalQuantity: Number(totalQuantity) || 0,
      lowStockThreshold: Number(lowStockThreshold) || 10,
      locationId: locationId || null,
      rackLocation: (rackLocation || '').trim(),
      floor: (floor || '').trim(),
      locker: (locker || '').trim(),
      image: storedImage,
      tagType: tagType || 'Passive UHF',
    });

    let generatedTags = [];
    if (autoGenerateTag !== false) {
      const tagCount = Math.min(Math.max(Number(totalQuantity) || 1, 1), 100);
      const tagDocs = Array.from({ length: tagCount }, (_, idx) => ({
        clientId: req.clientId,
        EPC: generateEpcHex('E280'),
        tagType: product.tagType || 'Passive UHF',
        productId: product._id,
        status: 'active',
        assignedAt: new Date(),
        history: [
          {
            action: 'AUTO_GENERATED',
            notes: `Auto-generated #${idx + 1}/${tagCount} for ${product.SKU}`,
            performedBy: req.user._id,
          },
        ],
      }));
      generatedTags = await RfidTag.insertMany(tagDocs);
    }

    if (product.totalQuantity > 0) {
      await InventoryTransaction.create({
        clientId: req.clientId,
        productId: product._id,
        locationId: product.locationId,
        transactionType: 'stock_in',
        quantity: product.totalQuantity,
        previousQuantity: 0,
        newQuantity: product.totalQuantity,
        reference: 'INITIAL_STOCK',
        performedBy: req.user._id,
        remarks: 'Initial stock on product creation',
      });
    }

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'CREATE_PRODUCT',
      module: 'products',
      entityId: product._id,
      details: { productName: product.productName, SKU: product.SKU },
    });

    const populated = await Product.findById(product._id)
      .populate('categoryId', 'categoryName')
      .populate('subCategoryId', 'categoryName');
    res.status(201).json({
      success: true,
      product: populated,
      tag: generatedTags[0] || null,
      tags: generatedTags,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/products
exports.getProducts = async (req, res, next) => {
  try {
    const { status = 'active', categoryId, tagged } = req.query;
    const filter = { clientId: req.clientId };
    if (status !== 'all') filter.status = status;
    if (categoryId) filter.categoryId = categoryId;

    const products = await Product.find(filter)
      .populate('categoryId', 'categoryName')
      .populate('subCategoryId', 'categoryName')
      .populate('locationId', 'locationName')
      .sort({ createdAt: -1 })
      .lean();

    // Attach active RFID tags count & EPCs for each product
    const productIds = products.map((p) => p._id);
    const activeTags = await RfidTag.find({
      clientId: req.clientId,
      productId: { $in: productIds },
      status: 'active',
    }).select('productId EPC tagType assignedAt');

    const tagsByProduct = {};
    activeTags.forEach((tag) => {
      const pid = tag.productId.toString();
      if (!tagsByProduct[pid]) tagsByProduct[pid] = [];
      tagsByProduct[pid].push(tag);
    });

    let enriched = products.map((p) => ({
      ...p,
      activeTags: tagsByProduct[p._id.toString()] || [],
      isTagged: (tagsByProduct[p._id.toString()] || []).length > 0,
    }));

    if (tagged === 'true') enriched = enriched.filter((p) => p.isTagged);
    if (tagged === 'false') enriched = enriched.filter((p) => !p.isTagged);

    res.json({ success: true, products: enriched });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/products/search?q=...
exports.searchProducts = async (req, res, next) => {
  try {
    const q = (req.query.q || '').trim();
    const filter = { clientId: req.clientId, status: 'active' };
    if (q) {
      filter.$or = [
        { productName: { $regex: q, $options: 'i' } },
        { SKU: { $regex: q, $options: 'i' } },
        { productCode: { $regex: q, $options: 'i' } },
      ];
    }

    const products = await Product.find(filter)
      .populate('categoryId', 'categoryName')
      .limit(50)
      .sort({ productName: 1 });

    res.json({ success: true, products });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/products/:id
exports.getProductById = async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, clientId: req.clientId })
      .populate('categoryId', 'categoryName')
      .populate('locationId', 'locationName');

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const [tags, transactions] = await Promise.all([
      RfidTag.find({ clientId: req.clientId, productId: product._id }).sort({ createdAt: -1 }),
      InventoryTransaction.find({ clientId: req.clientId, productId: product._id })
        .populate('performedBy', 'name email')
        .sort({ createdAt: -1 })
        .limit(20),
    ]);

    res.json({ success: true, product, tags, transactions });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/products/:id
exports.updateProduct = async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const allowed = [
      'productName',
      'SKU',
      'productCode',
      'categoryId',
      'subCategoryId',
      'description',
      'costPrice',
      'sellingPrice',
      'lowStockThreshold',
      'locationId',
      'rackLocation',
      'floor',
      'locker',
      'tagType',
      'status',
    ];
    allowed.forEach((field) => {
      if (req.body[field] !== undefined) {
        product[field] =
          req.body[field] === '' && (field === 'categoryId' || field === 'subCategoryId')
            ? null
            : req.body[field];
      }
    });

    if (req.body.image !== undefined) {
      product.image = req.body.image
        ? await uploadImageToR2({
            dataUrl: req.body.image,
            folder: `products/${req.clientId}`,
            fileNameHint: product.SKU,
          })
        : '';
    }

    await product.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'UPDATE_PRODUCT',
      module: 'products',
      entityId: product._id,
      details: req.body,
    });

    const populated = await Product.findById(product._id).populate('categoryId', 'categoryName');
    res.json({ success: true, product: populated });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/products/:id (Archive or soft delete)
exports.deleteProduct = async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    product.status = 'archived';
    await product.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'ARCHIVE_PRODUCT',
      module: 'products',
      entityId: product._id,
      details: { SKU: product.SKU },
    });

    res.json({ success: true, message: 'Product archived successfully', product });
  } catch (error) {
    next(error);
  }
};
