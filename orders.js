// routes/orders.js
// Create and manage orders on Zuka

const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { authMiddleware, sellerOnly } = require('../middleware/auth');

const COMMISSION_RATE = parseFloat(process.env.ZUKA_COMMISSION_RATE || 0.07);

// ── POST /api/orders ─────────────────────────────────
// Place a new order
router.post('/', authMiddleware, (req, res) => {
  try {
    const { product_id, quantity = 1, delivery_type = 'boda', delivery_address, notes } = req.body;

    if (!product_id) {
      return res.status(400).json({ success: false, message: 'Product ID is required.' });
    }

    const db = getDb();

    // Get product
    const product = db.prepare(`
      SELECT p.*, u.id as seller_user_id
      FROM products p
      JOIN users u ON p.seller_id = u.id
      WHERE p.id = ? AND p.status = 'active'
    `).get(product_id);

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found or no longer available.' });
    }

    if (product.seller_user_id === req.user.id) {
      return res.status(400).json({ success: false, message: "You can't buy your own product!" });
    }

    if (product.stock < quantity) {
      return res.status(400).json({
        success: false,
        message: `Only ${product.stock} item(s) available in stock.`
      });
    }

    // Calculate pricing
    const unitPrice      = product.price;
    const totalPrice     = unitPrice * quantity;
    const commission     = Math.round(totalPrice * COMMISSION_RATE);   // Zuka's 7%
    const sellerEarnings = totalPrice - commission;                     // Seller gets 93%

    const orderId = uuidv4();

    db.prepare(`
      INSERT INTO orders (id, buyer_id, seller_id, product_id, quantity, unit_price, total_price, commission, seller_earnings, delivery_type, delivery_address, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId, req.user.id, product.seller_user_id, product_id,
      parseInt(quantity), unitPrice, totalPrice, commission, sellerEarnings,
      delivery_type, delivery_address || '', notes || ''
    );

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);

    res.status(201).json({
      success: true,
      message: 'Order created! Please complete your payment to confirm.',
      data: {
        order,
        pricing: {
          unit_price:      unitPrice,
          quantity:        parseInt(quantity),
          total_price:     totalPrice,
          commission,
          seller_earnings: sellerEarnings,
          delivery_fee:    delivery_type === 'boda' ? 3000 : delivery_type === 'standard' ? 5000 : 0,
        }
      }
    });

  } catch (err) {
    console.error('Create order error:', err);
    res.status(500).json({ success: false, message: 'Could not create order.' });
  }
});

// ── GET /api/orders/my ───────────────────────────────
// Get buyer's orders
router.get('/my', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const { status } = req.query;

    let where = 'WHERE o.buyer_id = ?';
    const params = [req.user.id];

    if (status) {
      where += ' AND o.status = ?';
      params.push(status);
    }

    const orders = db.prepare(`
      SELECT o.*,
             p.title as product_title, p.emoji as product_emoji, p.image_url,
             u.name as seller_name, u.phone as seller_phone, u.avatar as seller_avatar
      FROM orders o
      JOIN products p ON o.product_id = p.id
      JOIN users u ON o.seller_id = u.id
      ${where}
      ORDER BY o.created_at DESC
    `).all(...params);

    res.json({ success: true, data: orders });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not fetch orders.' });
  }
});

// ── GET /api/orders/selling ──────────────────────────
// Get seller's incoming orders
router.get('/selling', authMiddleware, sellerOnly, (req, res) => {
  try {
    const db = getDb();
    const { status } = req.query;

    let where = 'WHERE o.seller_id = ?';
    const params = [req.user.id];

    if (status) {
      where += ' AND o.status = ?';
      params.push(status);
    }

    const orders = db.prepare(`
      SELECT o.*,
             p.title as product_title, p.emoji,
             u.name as buyer_name, u.phone as buyer_phone
      FROM orders o
      JOIN products p ON o.product_id = p.id
      JOIN users u ON o.buyer_id = u.id
      ${where}
      ORDER BY o.created_at DESC
    `).all(...params);

    // Stats for seller dashboard
    const stats = db.prepare(`
      SELECT
        COUNT(*) as total_orders,
        SUM(CASE WHEN status = 'delivered' THEN seller_earnings ELSE 0 END) as total_earned,
        SUM(CASE WHEN status NOT IN ('cancelled', 'refunded') THEN commission ELSE 0 END) as zuka_earned,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending_orders
      FROM orders WHERE seller_id = ?
    `).get(req.user.id);

    res.json({ success: true, data: { orders, stats } });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not fetch seller orders.' });
  }
});

// ── GET /api/orders/:id ──────────────────────────────
router.get('/:id', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const order = db.prepare(`
      SELECT o.*,
             p.title, p.emoji, p.description, p.image_url, p.video_url,
             buyer.name as buyer_name, buyer.phone as buyer_phone,
             seller.name as seller_name, seller.phone as seller_phone, seller.avatar as seller_avatar
      FROM orders o
      JOIN products p ON o.product_id = p.id
      JOIN users buyer ON o.buyer_id = buyer.id
      JOIN users seller ON o.seller_id = seller.id
      WHERE o.id = ? AND (o.buyer_id = ? OR o.seller_id = ?)
    `).get(req.params.id, req.user.id, req.user.id);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    res.json({ success: true, data: order });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not fetch order.' });
  }
});

// ── PUT /api/orders/:id/status ───────────────────────
// Update order status (seller only, for their orders)
router.put('/:id/status', authMiddleware, (req, res) => {
  try {
    const { status } = req.body;
    const validStatuses = ['processing', 'shipped', 'delivered', 'cancelled'];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status.' });
    }

    const db = getDb();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    // Sellers can update their own orders; buyers can cancel if not yet paid
    const isSeller = order.seller_id === req.user.id;
    const isBuyer  = order.buyer_id  === req.user.id;

    if (!isSeller && !(isBuyer && status === 'cancelled')) {
      return res.status(403).json({ success: false, message: 'You cannot update this order.' });
    }

    db.prepare(`UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, req.params.id);

    // Notify the other party
    const notifyUserId = isSeller ? order.buyer_id : order.seller_id;
    const statusMessages = {
      processing: '📦 Your order is being prepared!',
      shipped:    '🛵 Your order is on the way!',
      delivered:  '✅ Order delivered! Please leave a review.',
      cancelled:  '❌ Your order has been cancelled.',
    };

    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, body)
      VALUES (?, ?, 'order', ?, ?)
    `).run(uuidv4(), notifyUserId, `Order Update`, statusMessages[status]);

    res.json({ success: true, message: `Order marked as ${status}.` });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not update order status.' });
  }
});

// ── POST /api/orders/:id/review ──────────────────────
router.post('/:id/review', authMiddleware, (req, res) => {
  try {
    const { rating, comment } = req.body;

    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, message: 'Rating must be between 1 and 5.' });
    }

    const db = getDb();
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND buyer_id = ?').get(req.params.id, req.user.id);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (order.status !== 'delivered') {
      return res.status(400).json({ success: false, message: 'You can only review delivered orders.' });
    }

    // Check if already reviewed
    const existing = db.prepare('SELECT id FROM reviews WHERE order_id = ?').get(req.params.id);
    if (existing) {
      return res.status(400).json({ success: false, message: 'You already reviewed this order.' });
    }

    db.prepare(`
      INSERT INTO reviews (id, product_id, reviewer_id, order_id, rating, comment)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), order.product_id, req.user.id, req.params.id, parseInt(rating), comment || '');

    res.json({ success: true, message: 'Review submitted! Thank you ⭐' });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not submit review.' });
  }
});

module.exports = router;
