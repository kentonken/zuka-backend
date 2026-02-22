// routes/products.js
// All product endpoints: browse, search, create, update, delete

const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const path = require('path');
const { getDb } = require('../config/db');
const { authMiddleware, sellerOnly } = require('../middleware/auth');

// ── File Upload Setup ────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: (file) =>
      file.fieldname === 'video'
        ? parseInt(process.env.MAX_VIDEO_SIZE_MB || 50) * 1024 * 1024
        : parseInt(process.env.MAX_IMAGE_SIZE_MB || 5) * 1024 * 1024
  },
  fileFilter: (req, file, cb) => {
    if (file.fieldname === 'video') {
      cb(null, file.mimetype.startsWith('video/'));
    } else {
      cb(null, file.mimetype.startsWith('image/'));
    }
  }
});

// ── Helper: Format product ───────────────────────────
function formatProduct(p, userId = null, db) {
  let isLiked = false;
  let isSaved = false;

  if (userId) {
    isLiked = !!db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND product_id = ?').get(userId, p.id);
    isSaved = !!db.prepare('SELECT 1 FROM saved WHERE user_id = ? AND product_id = ?').get(userId, p.id);
  }

  const avgRating = db.prepare('SELECT AVG(rating) as avg, COUNT(*) as count FROM reviews WHERE product_id = ?').get(p.id);

  return {
    ...p,
    is_liked: isLiked,
    is_saved: isSaved,
    rating: avgRating.avg ? parseFloat(avgRating.avg.toFixed(1)) : 0,
    review_count: avgRating.count,
    discount_percent: p.old_price ? Math.round((1 - p.price / p.old_price) * 100) : 0,
  };
}

// ── GET /api/products ────────────────────────────────
// Browse all products with filters
router.get('/', (req, res) => {
  try {
    const {
      category, search, sort = 'latest',
      page = 1, limit = 10, seller_id
    } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const db = getDb();

    let where = ["p.status = 'active'"];
    const params = [];

    if (category && category !== 'All') {
      where.push('p.category = ?');
      params.push(category);
    }

    if (search) {
      where.push('(p.title LIKE ? OR p.description LIKE ? OR u.name LIKE ?)');
      const q = `%${search}%`;
      params.push(q, q, q);
    }

    if (seller_id) {
      where.push('p.seller_id = ?');
      params.push(seller_id);
    }

    const orderBy = {
      latest:   'p.created_at DESC',
      popular:  'p.likes DESC',
      price_low:  'p.price ASC',
      price_high: 'p.price DESC',
    }[sort] || 'p.created_at DESC';

    const whereStr = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const countRow = db.prepare(`
      SELECT COUNT(*) as total
      FROM products p
      JOIN users u ON p.seller_id = u.id
      ${whereStr}
    `).get(...params);

    const rows = db.prepare(`
      SELECT
        p.*,
        u.name as seller_name,
        u.phone as seller_phone,
        u.avatar as seller_avatar,
        u.verified as seller_verified,
        u.is_seller
      FROM products p
      JOIN users u ON p.seller_id = u.id
      ${whereStr}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `).all(...params, parseInt(limit), offset);

    const userId = req.headers['x-user-id'] || null;
    const products = rows.map(p => formatProduct(p, userId, db));

    res.json({
      success: true,
      data: {
        products,
        pagination: {
          total: countRow.total,
          page: parseInt(page),
          pages: Math.ceil(countRow.total / parseInt(limit)),
          limit: parseInt(limit),
        }
      }
    });

  } catch (err) {
    console.error('Get products error:', err);
    res.status(500).json({ success: false, message: 'Could not fetch products.' });
  }
});

// ── GET /api/products/trending ───────────────────────
router.get('/trending', (req, res) => {
  try {
    const db = getDb();
    const userId = req.headers['x-user-id'] || null;

    const rows = db.prepare(`
      SELECT p.*, u.name as seller_name, u.avatar as seller_avatar, u.verified as seller_verified
      FROM products p
      JOIN users u ON p.seller_id = u.id
      WHERE p.status = 'active'
      ORDER BY p.likes DESC, p.views DESC
      LIMIT 10
    `).all();

    const products = rows.map(p => formatProduct(p, userId, db));
    res.json({ success: true, data: products });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not fetch trending products.' });
  }
});

// ── GET /api/products/:id ────────────────────────────
router.get('/:id', (req, res) => {
  try {
    const db = getDb();
    const userId = req.headers['x-user-id'] || null;

    const product = db.prepare(`
      SELECT p.*, u.name as seller_name, u.phone as seller_phone,
             u.avatar as seller_avatar, u.verified as seller_verified
      FROM products p
      JOIN users u ON p.seller_id = u.id
      WHERE p.id = ?
    `).get(req.params.id);

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    // Increment view count
    db.prepare('UPDATE products SET views = views + 1 WHERE id = ?').run(req.params.id);

    // Get reviews
    const reviews = db.prepare(`
      SELECT r.*, u.name as reviewer_name, u.avatar as reviewer_avatar
      FROM reviews r
      JOIN users u ON r.reviewer_id = u.id
      WHERE r.product_id = ?
      ORDER BY r.created_at DESC
      LIMIT 20
    `).all(req.params.id);

    const formatted = formatProduct(product, userId, db);

    res.json({
      success: true,
      data: { ...formatted, reviews }
    });

  } catch (err) {
    console.error('Get product error:', err);
    res.status(500).json({ success: false, message: 'Could not fetch product.' });
  }
});

// ── POST /api/products ───────────────────────────────
// Create a new product listing
router.post('/', authMiddleware, sellerOnly, upload.fields([
  { name: 'video', maxCount: 1 },
  { name: 'image', maxCount: 1 }
]), (req, res) => {
  try {
    const { title, description, price, old_price, category, stock, location, emoji } = req.body;

    if (!title || !price || !category) {
      return res.status(400).json({
        success: false,
        message: 'Title, price, and category are required.'
      });
    }

    if (isNaN(price) || parseFloat(price) <= 0) {
      return res.status(400).json({ success: false, message: 'Please enter a valid price.' });
    }

    const db = getDb();
    const productId = uuidv4();

    const videoUrl = req.files?.video ? `/uploads/${req.files.video[0].filename}` : null;
    const imageUrl = req.files?.image ? `/uploads/${req.files.image[0].filename}` : null;

    db.prepare(`
      INSERT INTO products (id, seller_id, title, description, price, old_price, category, stock, location, video_url, image_url, emoji)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      productId, req.user.id, title.trim(), description || '',
      parseFloat(price), old_price ? parseFloat(old_price) : null,
      category, parseInt(stock) || 1, location || '',
      videoUrl, imageUrl, emoji || '📦'
    );

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);

    res.status(201).json({
      success: true,
      message: 'Product posted successfully! 🎉 Buyers can now see it.',
      data: product
    });

  } catch (err) {
    console.error('Create product error:', err);
    res.status(500).json({ success: false, message: 'Could not create product.' });
  }
});

// ── PUT /api/products/:id ────────────────────────────
router.put('/:id', authMiddleware, sellerOnly, (req, res) => {
  try {
    const db = getDb();
    const product = db.prepare('SELECT * FROM products WHERE id = ? AND seller_id = ?').get(req.params.id, req.user.id);

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found or you do not own it.' });
    }

    const { title, description, price, old_price, category, stock, location, emoji, status } = req.body;

    db.prepare(`
      UPDATE products SET
        title = ?, description = ?, price = ?, old_price = ?,
        category = ?, stock = ?, location = ?, emoji = ?, status = ?,
        updated_at = datetime('now')
      WHERE id = ? AND seller_id = ?
    `).run(
      title || product.title,
      description !== undefined ? description : product.description,
      price ? parseFloat(price) : product.price,
      old_price !== undefined ? parseFloat(old_price) : product.old_price,
      category || product.category,
      stock !== undefined ? parseInt(stock) : product.stock,
      location || product.location,
      emoji || product.emoji,
      status || product.status,
      req.params.id, req.user.id
    );

    res.json({ success: true, message: 'Product updated successfully!' });

  } catch (err) {
    console.error('Update product error:', err);
    res.status(500).json({ success: false, message: 'Could not update product.' });
  }
});

// ── DELETE /api/products/:id ─────────────────────────
router.delete('/:id', authMiddleware, sellerOnly, (req, res) => {
  try {
    const db = getDb();
    const product = db.prepare('SELECT id FROM products WHERE id = ? AND seller_id = ?').get(req.params.id, req.user.id);

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    // Soft delete — just mark as removed
    db.prepare("UPDATE products SET status = 'removed' WHERE id = ?").run(req.params.id);

    res.json({ success: true, message: 'Product removed from your shop.' });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not remove product.' });
  }
});

// ── POST /api/products/:id/like ──────────────────────
router.post('/:id/like', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND product_id = ?').get(req.user.id, req.params.id);

    if (existing) {
      db.prepare('DELETE FROM likes WHERE user_id = ? AND product_id = ?').run(req.user.id, req.params.id);
      db.prepare('UPDATE products SET likes = MAX(0, likes - 1) WHERE id = ?').run(req.params.id);
      res.json({ success: true, liked: false, message: 'Removed from likes' });
    } else {
      db.prepare('INSERT INTO likes (user_id, product_id) VALUES (?, ?)').run(req.user.id, req.params.id);
      db.prepare('UPDATE products SET likes = likes + 1 WHERE id = ?').run(req.params.id);
      res.json({ success: true, liked: true, message: 'Added to likes ❤️' });
    }

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not process like.' });
  }
});

// ── POST /api/products/:id/save ──────────────────────
router.post('/:id/save', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT 1 FROM saved WHERE user_id = ? AND product_id = ?').get(req.user.id, req.params.id);

    if (existing) {
      db.prepare('DELETE FROM saved WHERE user_id = ? AND product_id = ?').run(req.user.id, req.params.id);
      res.json({ success: true, saved: false, message: 'Removed from saved' });
    } else {
      db.prepare('INSERT INTO saved (user_id, product_id) VALUES (?, ?)').run(req.user.id, req.params.id);
      res.json({ success: true, saved: true, message: 'Saved! 🔖' });
    }

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not save product.' });
  }
});

// ── GET /api/products/saved/list ─────────────────────
router.get('/saved/list', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const rows = db.prepare(`
      SELECT p.*, u.name as seller_name, u.avatar as seller_avatar
      FROM saved s
      JOIN products p ON s.product_id = p.id
      JOIN users u ON p.seller_id = u.id
      WHERE s.user_id = ? AND p.status = 'active'
      ORDER BY s.created_at DESC
    `).all(req.user.id);

    res.json({ success: true, data: rows });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not fetch saved products.' });
  }
});

module.exports = router;
