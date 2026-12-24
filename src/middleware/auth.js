const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Client = require('../models/Client');

// Protect routes using JWT
const protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized, no token provided' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');

    if (!user) {
      return res.status(401).json({ success: false, message: 'User no longer exists' });
    }

    if (user.status !== 'active') {
      return res.status(403).json({ success: false, message: 'Account is deactivated. Contact administrator.' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Not authorized, token invalid or expired' });
  }
};

// Role-based access control
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Role '${req.user ? req.user.role : 'unknown'}' is not authorized to access this resource`,
      });
    }
    next();
  };
};

// Multi-tenant client isolation middleware
// Enforces that client users only ever access their own clientId,
// and admins only access their assignedClients (or clients in their assigned city).
const resolveTenant = async (req, res, next) => {
  const requestedClientId =
    req.headers['x-client-id'] || req.query.clientId || (req.body && req.body.clientId);

  if (req.user.role === 'client') {
    if (!req.user.clientId) {
      return res.status(403).json({ success: false, message: 'Client account is not linked to a business profile' });
    }
    if (requestedClientId && requestedClientId.toString() !== req.user.clientId.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Cross-tenant access is strictly prohibited',
      });
    }
    req.clientId = req.user.clientId;
    return next();
  }

  if (req.user.role === 'admin') {
    if (!requestedClientId) {
      return res.status(400).json({
        success: false,
        message: 'Please select an assigned client (x-client-id header or clientId parameter)',
      });
    }
    let isAssigned = (req.user.assignedClients || []).some(
      (id) => id.toString() === requestedClientId.toString()
    );
    if (!isAssigned && req.user.city) {
      const escapedCity = req.user.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const cityMatch = await Client.exists({
        _id: requestedClientId,
        city: new RegExp(`^${escapedCity}$`, 'i'),
      });
      if (cityMatch) isAssigned = true;
    }
    if (!isAssigned) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: You are not assigned to this client',
      });
    }
    req.clientId = requestedClientId;
    return next();
  }

  if (req.user.role === 'superadmin') {
    if (!requestedClientId) {
      return res.status(400).json({
        success: false,
        message: 'Please specify a clientId (x-client-id header or clientId parameter) for client-scoped operations',
      });
    }
    req.clientId = requestedClientId;
    return next();
  }

  return res.status(403).json({ success: false, message: 'Unauthorized role' });
};

module.exports = { protect, authorize, resolveTenant };
