const Category = require('../models/Category');
const Product = require('../models/Product');
const { logAudit } = require('../utils/auditLogger');

// POST /api/v1/categories
exports.createCategory = async (req, res, next) => {
  try {
    const { categoryName, description, parentCategoryId } = req.body;
    if (!categoryName) {
      return res.status(400).json({ success: false, message: 'categoryName is required' });
    }

    const category = await Category.create({
      clientId: req.clientId,
      categoryName,
      description,
      parentCategoryId: parentCategoryId || null,
    });

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'CREATE_CATEGORY',
      module: 'categories',
      entityId: category._id,
      details: { categoryName },
    });

    res.status(201).json({ success: true, category });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/categories
exports.getCategories = async (req, res, next) => {
  try {
    const categories = await Category.find({ clientId: req.clientId })
      .populate('parentCategoryId', 'categoryName')
      .sort({ categoryName: 1 })
      .lean();
    const counts = await Product.aggregate([
      { $match: { clientId: categories[0]?.clientId || req.clientId, status: 'active' } },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]);
    const countMap = {};
    counts.forEach((c) => {
      if (c._id) countMap[c._id.toString()] = c.count;
    });

    const enriched = categories.map((cat) => ({
      ...cat,
      productCount: countMap[cat._id.toString()] || 0,
    }));

    res.json({ success: true, categories: enriched });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/categories/:id
exports.updateCategory = async (req, res, next) => {
  try {
    const category = await Category.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    if (req.body.categoryName !== undefined) category.categoryName = req.body.categoryName;
    if (req.body.description !== undefined) category.description = req.body.description;
    if (req.body.status !== undefined) category.status = req.body.status;

    await category.save();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'UPDATE_CATEGORY',
      module: 'categories',
      entityId: category._id,
      details: req.body,
    });

    res.json({ success: true, category });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/v1/categories/:id
exports.deleteCategory = async (req, res, next) => {
  try {
    const category = await Category.findOne({ _id: req.params.id, clientId: req.clientId });
    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    await Product.updateMany(
      { clientId: req.clientId, categoryId: category._id },
      { categoryId: null }
    );
    await category.deleteOne();

    await logAudit({
      clientId: req.clientId,
      userId: req.user._id,
      action: 'DELETE_CATEGORY',
      module: 'categories',
      entityId: category._id,
      details: { categoryName: category.categoryName },
    });

    res.json({ success: true, message: 'Category deleted successfully' });
  } catch (error) {
    next(error);
  }
};
