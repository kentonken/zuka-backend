// middleware/auth.js
// Protects routes — verifies JWT token

const jwt = require('jsonwebtoken');
const { getDb } = require('../config/db');

function authMiddleware(req, res, next) {
  try {
    // Get token from header
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // "Bearer TOKEN"

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. Please log in first.'
      });
    }

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Check user still exists in DB
    const db = getDb();
    const user = db.prepare('SELECT id, name, phone, role, is_seller FROM users WHERE id = ?').get(decoded.id);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User account no longer exists.'
      });
    }

    req.user = user;
    next();

  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Session expired. Please log in again.' });
    }
    return res.status(401).json({ success: false, message: 'Invalid token.' });
  }
}

// Only allow sellers
function sellerOnly(req, res, next) {
  if (!req.user.is_seller) {
    return res.status(403).json({
      success: false,
      message: 'You need a seller account to do this. Set up your shop first!'
    });
  }
  next();
}

// Only allow admins
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      message: 'Admin access required.'
    });
  }
  next();
}

module.exports = { authMiddleware, sellerOnly, adminOnly };
