const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const Client = require('../models/Client');
const { logAudit } = require('../utils/auditLogger');

const mergeAdminCityClients = async (userObj) => {
  if (userObj.role !== 'admin' || !userObj.city) return userObj;
  const escapedCity = userObj.city.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cityClients = await Client.find({ city: new RegExp(`^${escapedCity}$`, 'i') })
    .select('businessName ownerName email businessType city status');
  const existingIds = new Set((userObj.assignedClients || []).map((c) => c._id.toString()));
  const merged = [...(userObj.assignedClients || [])];
  cityClients.forEach((c) => {
    if (!existingIds.has(c._id.toString())) merged.push(c);
  });
  userObj.assignedClients = merged;
  return userObj;
};

const generateTokens = (user) => {
  const accessToken = jwt.sign(
    { id: user._id, role: user.role, clientId: user.clientId },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE || '3d' }
  );
  const refreshToken = jwt.sign(
    { id: user._id },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: process.env.JWT_REFRESH_EXPIRE || '3d' }
  );
  return { accessToken, refreshToken };
};

// POST /api/v1/auth/login
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() })
      .select('+password')
      .populate('clientId', 'businessName businessType status multiLocationEnabled settings')
      .populate('assignedClients', 'businessName businessType status');

    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    if (user.status !== 'active') {
      return res.status(403).json({ success: false, message: 'User account is deactivated' });
    }

    if (user.role === 'client' && user.clientId && user.clientId.status !== 'active') {
      return res.status(403).json({ success: false, message: 'Business client account is deactivated' });
    }

    const { accessToken, refreshToken } = generateTokens(user);
    user.refreshToken = refreshToken;
    user.lastLoginAt = new Date();
    await user.save({ validateBeforeSave: false });

    await logAudit({
      clientId: user.clientId ? user.clientId._id : null,
      userId: user._id,
      action: 'LOGIN',
      module: 'auth',
      entityId: user._id,
      details: { role: user.role, email: user.email },
    });

    const userObj = user.toObject();
    delete userObj.password;
    delete userObj.refreshToken;
    await mergeAdminCityClients(userObj);

    res.json({
      success: true,
      accessToken,
      refreshToken,
      user: userObj,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/auth/logout
exports.logout = async (req, res, next) => {
  try {
    if (req.user) {
      await User.findByIdAndUpdate(req.user._id, { refreshToken: null });
      await logAudit({
        clientId: req.user.clientId || null,
        userId: req.user._id,
        action: 'LOGOUT',
        module: 'auth',
        entityId: req.user._id,
      });
    }
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    next(error);
  }
};

// GET /api/v1/auth/me
exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id)
      .populate('clientId', 'businessName ownerName email phone address city businessType status multiLocationEnabled settings')
      .populate('assignedClients', 'businessName ownerName email city businessType status');

    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }

    // Sliding 3-day session: extend both access & refresh tokens whenever active user returns
    const tokens = generateTokens(user);
    user.refreshToken = tokens.refreshToken;
    user.lastLoginAt = new Date();
    await user.save({ validateBeforeSave: false });

    const userObj = user.toObject();
    delete userObj.password;
    delete userObj.refreshToken;
    await mergeAdminCityClients(userObj);

    res.json({
      success: true,
      user: userObj,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/auth/refresh
exports.refreshToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ success: false, message: 'Refresh token is required' });
    }

    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    const user = await User.findById(decoded.id).select('+refreshToken');

    if (!user || user.refreshToken !== refreshToken) {
      return res.status(401).json({ success: false, message: 'Invalid refresh token' });
    }

    if (user.status !== 'active') {
      return res.status(403).json({ success: false, message: 'Account is deactivated' });
    }

    const tokens = generateTokens(user);
    user.refreshToken = tokens.refreshToken;
    await user.save({ validateBeforeSave: false });

    res.json({ success: true, ...tokens });
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Refresh token expired or invalid' });
  }
};

// POST /api/v1/auth/forgot-password
exports.forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.json({
        success: true,
        message: 'If an account with that email exists, a reset token has been generated.',
      });
    }

    const resetToken = crypto.randomBytes(20).toString('hex');
    user.resetPasswordToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.resetPasswordExpires = Date.now() + 30 * 60 * 1000; // 30 minutes
    await user.save({ validateBeforeSave: false });

    res.json({
      success: true,
      message: 'Password reset token generated',
      ...(process.env.NODE_ENV !== 'production' && { resetToken }),
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/v1/auth/reset-password
exports.resetPassword = async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Valid reset token and newPassword (min 6 chars) are required',
      });
    }

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token' });
    }

    user.password = newPassword;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    res.json({ success: true, message: 'Password reset successful. You can now log in.' });
  } catch (error) {
    next(error);
  }
};

// PUT /api/v1/auth/profile
exports.updateProfile = async (req, res, next) => {
  try {
    const { name, email, password, phone, address } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (name !== undefined && name.trim()) user.name = name.trim();
    if (email !== undefined && email.trim()) user.email = email.toLowerCase().trim();
    if (password && password.trim().length > 0) {
      if (password.trim().length < 6) {
        return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
      }
      user.password = password.trim();
    }

    await user.save();

    if (user.role === 'client' && user.clientId) {
      const client = await Client.findById(user.clientId);
      if (client) {
        if (name !== undefined && name.trim()) client.ownerName = name.trim();
        if (email !== undefined && email.trim()) client.email = email.toLowerCase().trim();
        if (phone !== undefined) client.phone = phone.trim();
        if (address !== undefined) client.address = address.trim();
        await client.save();
      }
    }

    await logAudit({
      clientId: user.clientId || null,
      userId: user._id,
      action: 'UPDATE_PROFILE',
      module: 'auth',
      entityId: user._id,
    });

    const updated = await User.findById(user._id)
      .populate('clientId', 'businessName ownerName email phone address state city businessType status multiLocationEnabled settings')
      .populate('assignedClients', 'businessName ownerName email city businessType status');

    const userObj = updated.toObject();
    await mergeAdminCityClients(userObj);

    res.json({ success: true, user: userObj });
  } catch (error) {
    next(error);
  }
};
