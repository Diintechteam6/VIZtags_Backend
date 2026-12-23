const express = require('express');
const router = express.Router();
const categoryController = require('../controllers/categoryController');
const { protect, resolveTenant } = require('../middleware/auth');

router.use(protect, resolveTenant);

router.post('/', categoryController.createCategory);
router.get('/', categoryController.getCategories);
router.put('/:id', categoryController.updateCategory);
router.delete('/:id', categoryController.deleteCategory);

module.exports = router;
