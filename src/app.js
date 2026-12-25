const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const errorHandler = require('./middleware/errorHandler');

const authRoutes = require('./routes/authRoutes');
const superAdminRoutes = require('./routes/superAdminRoutes');
const adminRoutes = require('./routes/adminRoutes');
const productRoutes = require('./routes/productRoutes');
const categoryRoutes = require('./routes/categoryRoutes');
const rfidTagRoutes = require('./routes/rfidTagRoutes');
const printingRoutes = require('./routes/printingRoutes');
const scanningRoutes = require('./routes/scanningRoutes');
const inventoryRoutes = require('./routes/inventoryRoutes');
const clientOperationsRoutes = require('./routes/clientOperationsRoutes');

const app = express();

// Security & parsing middleware
app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || '*',
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later.' },
});
app.use('/api/v1', apiLimiter);

// Health check
app.get('/api/v1/health', (req, res) => {
  res.json({ success: true, service: 'VizTags API', version: '1.0.0', timestamp: new Date() });
});

// Mount API v1 routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/superadmin', superAdminRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/products', productRoutes);
app.use('/api/v1/categories', categoryRoutes);
app.use('/api/v1/rfid-tags', rfidTagRoutes);
app.use('/api/v1', printingRoutes);
app.use('/api/v1', scanningRoutes);
app.use('/api/v1/inventory', inventoryRoutes);
app.use('/api/v1', clientOperationsRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// Global error handler
app.use(errorHandler);

module.exports = app;
