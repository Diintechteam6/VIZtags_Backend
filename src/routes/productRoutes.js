const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const { protect, resolveTenant } = require('../middleware/auth');

router.use(protect, resolveTenant);

router.get('/search', productController.searchProducts);
router.post('/', productController.createProduct);
router.get('/', productController.getProducts);
router.get('/:id', productController.getProductById);
router.put('/:id', productController.updateProduct);
router.delete('/:id', productController.deleteProduct);

module.exports = router;
