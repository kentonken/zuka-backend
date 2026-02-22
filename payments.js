// routes/payments.js
// Real MTN Mobile Money + Airtel Money payment integration
// This is where Zuka makes its 7% commission!

const express = require('express');
const router = express.Router();
const axios = require('axios');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../config/db');
const { authMiddleware } = require('../middleware/auth');

const COMMISSION_RATE = parseFloat(process.env.ZUKA_COMMISSION_RATE || 0.07);

// ════════════════════════════════════════════════════
//  MTN MOBILE MONEY
//  Docs: https://momodeveloper.mtn.com/docs
// ════════════════════════════════════════════════════

class MTNMoMo {
  constructor() {
    this.baseUrl = process.env.MTN_MOMO_BASE_URL;
    this.subscriptionKey = process.env.MTN_SUBSCRIPTION_KEY;
    this.environment = process.env.MTN_ENVIRONMENT || 'sandbox';
  }

  // Step 1: Get access token
  async getToken() {
    const credentials = Buffer.from(
      `${process.env.MTN_API_USER}:${process.env.MTN_API_KEY}`
    ).toString('base64');

    const response = await axios.post(
      `${this.baseUrl}/collection/token/`,
      {},
      {
        headers: {
          Authorization: `Basic ${credentials}`,
          'Ocp-Apim-Subscription-Key': this.subscriptionKey,
        }
      }
    );
    return response.data.access_token;
  }

  // Step 2: Request payment from customer
  async requestPayment({ amount, phoneNumber, externalRef, payerMessage, payeeNote }) {
    const token = await this.getToken();
    const referenceId = uuidv4();

    // MTN formats: remove leading 0, add 256 for Uganda
    const formattedPhone = phoneNumber.replace(/^0/, '256');

    await axios.post(
      `${this.baseUrl}/collection/v1_0/requesttopay`,
      {
        amount: amount.toString(),
        currency: 'UGX',
        externalId: externalRef,
        payer: {
          partyIdType: 'MSISDN',
          partyId: formattedPhone,
        },
        payerMessage: payerMessage || 'Zuka payment',
        payeeNote: payeeNote || 'Thank you for shopping on Zuka!',
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Reference-Id': referenceId,
          'X-Target-Environment': this.environment,
          'Ocp-Apim-Subscription-Key': this.subscriptionKey,
          'Content-Type': 'application/json',
        }
      }
    );

    return referenceId; // Use this to check payment status
  }

  // Step 3: Check payment status
  async checkStatus(referenceId) {
    const token = await this.getToken();

    const response = await axios.get(
      `${this.baseUrl}/collection/v1_0/requesttopay/${referenceId}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Target-Environment': this.environment,
          'Ocp-Apim-Subscription-Key': this.subscriptionKey,
        }
      }
    );

    return response.data; // { status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' }
  }
}

// ════════════════════════════════════════════════════
//  AIRTEL MONEY
//  Docs: https://developers.airtel.africa/documentation
// ════════════════════════════════════════════════════

class AirtelMoney {
  constructor() {
    this.baseUrl = process.env.AIRTEL_BASE_URL;
    this.clientId = process.env.AIRTEL_CLIENT_ID;
    this.clientSecret = process.env.AIRTEL_CLIENT_SECRET;
  }

  // Step 1: Get OAuth2 token
  async getToken() {
    const response = await axios.post(
      `${this.baseUrl}/auth/oauth2/token`,
      {
        client_id: this.clientId,
        client_secret: this.clientSecret,
        grant_type: 'client_credentials',
      },
      {
        headers: { 'Content-Type': 'application/json' }
      }
    );
    return response.data.access_token;
  }

  // Step 2: Request payment
  async requestPayment({ amount, phoneNumber, externalRef, description }) {
    const token = await this.getToken();
    const referenceId = uuidv4();

    // Airtel Uganda format: 256XXXXXXXXX
    const formattedPhone = phoneNumber.replace(/^0/, '256').replace(/^\+/, '');

    await axios.post(
      `${this.baseUrl}/merchant/v2/payments/`,
      {
        reference: referenceId,
        subscriber: {
          country: 'UG',
          currency: 'UGX',
          msisdn: formattedPhone,
        },
        transaction: {
          amount: amount.toString(),
          country: 'UG',
          currency: 'UGX',
          id: externalRef,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Country': 'UG',
          'X-Currency': 'UGX',
        }
      }
    );

    return referenceId;
  }

  // Step 3: Check payment status
  async checkStatus(transactionId) {
    const token = await this.getToken();

    const response = await axios.get(
      `${this.baseUrl}/standard/v1/payments/${transactionId}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Country': 'UG',
          'X-Currency': 'UGX',
        }
      }
    );

    return response.data;
  }
}

const mtn    = new MTNMoMo();
const airtel = new AirtelMoney();

// ── POST /api/payments/initiate ──────────────────────
// Start a payment for an order
router.post('/initiate', authMiddleware, async (req, res) => {
  try {
    const { order_id, phone_number, provider } = req.body;

    if (!order_id || !phone_number || !provider) {
      return res.status(400).json({
        success: false,
        message: 'Order ID, phone number, and payment provider are required.'
      });
    }

    if (!['mtn', 'airtel'].includes(provider)) {
      return res.status(400).json({ success: false, message: 'Provider must be mtn or airtel.' });
    }

    const db = getDb();

    // Get order
    const order = db.prepare(`
      SELECT o.*, p.title as product_title, u.name as seller_name
      FROM orders o
      JOIN products p ON o.product_id = p.id
      JOIN users u ON o.seller_id = u.id
      WHERE o.id = ? AND o.buyer_id = ?
    `).get(order_id, req.user.id);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (order.payment_status === 'successful') {
      return res.status(400).json({ success: false, message: 'This order is already paid.' });
    }

    const paymentId = uuidv4();
    const externalRef = `ZUKA-${order_id.slice(0, 8)}-${Date.now()}`;

    // Create payment record
    db.prepare(`
      INSERT INTO payments (id, order_id, user_id, amount, provider, phone_number, external_ref)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(paymentId, order_id, req.user.id, order.total_price, provider, phone_number, externalRef);

    // Initiate payment with provider
    let referenceId;
    try {
      if (provider === 'mtn') {
        referenceId = await mtn.requestPayment({
          amount: Math.round(order.total_price),
          phoneNumber: phone_number,
          externalRef,
          payerMessage: `Pay for ${order.product_title} on Zuka`,
          payeeNote: `Zuka order ${order_id.slice(0, 8)}`,
        });
      } else {
        referenceId = await airtel.requestPayment({
          amount: Math.round(order.total_price),
          phoneNumber: phone_number,
          externalRef,
          description: `Zuka: ${order.product_title}`,
        });
      }

      // Update payment with reference
      db.prepare(`
        UPDATE payments SET external_ref = ?, status = 'initiated', updated_at = datetime('now')
        WHERE id = ?
      `).run(referenceId, paymentId);

      // Update order status
      db.prepare(`
        UPDATE orders SET payment_method = ?, payment_ref = ?, payment_status = 'initiated', status = 'payment_initiated', updated_at = datetime('now')
        WHERE id = ?
      `).run(provider, referenceId, order_id);

      res.json({
        success: true,
        message: `Payment request sent to your ${provider === 'mtn' ? 'MTN' : 'Airtel'} number! Check your phone and enter your PIN to confirm.`,
        data: {
          payment_id: paymentId,
          reference_id: referenceId,
          amount: order.total_price,
          provider,
          message: 'Check your phone for the payment prompt!'
        }
      });

    } catch (payErr) {
      // Payment initiation failed
      db.prepare("UPDATE payments SET status = 'failed', updated_at = datetime('now') WHERE id = ?").run(paymentId);

      console.error('Payment initiation error:', payErr.response?.data || payErr.message);
      res.status(502).json({
        success: false,
        message: 'Could not reach Mobile Money service. Please check your number and try again.',
        error: process.env.NODE_ENV === 'development' ? payErr.message : undefined
      });
    }

  } catch (err) {
    console.error('Payment error:', err);
    res.status(500).json({ success: false, message: 'Payment service error. Please try again.' });
  }
});

// ── GET /api/payments/:paymentId/status ──────────────
// Poll payment status — call this every 3–5 seconds after initiation
router.get('/:paymentId/status', authMiddleware, async (req, res) => {
  try {
    const db = getDb();
    const payment = db.prepare('SELECT * FROM payments WHERE id = ? AND user_id = ?').get(req.params.paymentId, req.user.id);

    if (!payment) {
      return res.status(404).json({ success: false, message: 'Payment not found.' });
    }

    if (payment.status === 'successful') {
      return res.json({ success: true, data: { status: 'successful', payment } });
    }

    // Check with provider
    let providerStatus;
    try {
      if (payment.provider === 'mtn') {
        providerStatus = await mtn.checkStatus(payment.external_ref);
      } else {
        providerStatus = await airtel.checkStatus(payment.external_ref);
      }

      const rawStatus = (providerStatus.status || providerStatus?.data?.transaction?.status || 'PENDING').toUpperCase();
      const isSuccess = rawStatus === 'SUCCESSFUL' || rawStatus === 'SUCCESS';
      const isFailed  = rawStatus === 'FAILED' || rawStatus === 'REJECTED';

      if (isSuccess) {
        // ✅ Payment confirmed!
        db.prepare(`UPDATE payments SET status = 'successful', raw_response = ?, updated_at = datetime('now') WHERE id = ?`).run(JSON.stringify(providerStatus), payment.id);

        // Update order to paid
        db.prepare(`UPDATE orders SET payment_status = 'paid', status = 'processing', updated_at = datetime('now') WHERE id = ?`).run(payment.order_id);

        // Credit seller's wallet (minus commission)
        const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(payment.order_id);
        db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(order.seller_earnings, order.seller_id);

        // Deduct stock
        db.prepare('UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?').run(order.quantity, order.product_id);

        // Notify seller
        db.prepare(`
          INSERT INTO notifications (id, user_id, type, title, body)
          VALUES (?, ?, 'order', '💰 New Sale! You made money!', ?)
        `).run(uuidv4(), order.seller_id, `You just sold ${order.quantity} item(s) and earned UGX ${order.seller_earnings.toLocaleString()}. It's in your wallet!`);

        // Notify buyer
        db.prepare(`
          INSERT INTO notifications (id, user_id, type, title, body)
          VALUES (?, ?, 'order', '✅ Payment confirmed!', ?)
        `).run(uuidv4(), order.buyer_id, `Your order has been confirmed! The seller will prepare it now.`);

        return res.json({
          success: true,
          data: {
            status: 'successful',
            message: '🎉 Payment confirmed! Your order is now being prepared.',
            payment: { ...payment, status: 'successful' }
          }
        });

      } else if (isFailed) {
        db.prepare(`UPDATE payments SET status = 'failed', updated_at = datetime('now') WHERE id = ?`).run(payment.id);
        db.prepare(`UPDATE orders SET payment_status = 'failed', updated_at = datetime('now') WHERE id = ?`).run(payment.order_id);

        return res.json({
          success: true,
          data: { status: 'failed', message: 'Payment was declined or cancelled. Please try again.' }
        });

      } else {
        // Still pending
        return res.json({
          success: true,
          data: { status: 'pending', message: 'Waiting for you to confirm on your phone...' }
        });
      }

    } catch (checkErr) {
      console.error('Status check error:', checkErr.message);
      return res.json({
        success: true,
        data: { status: 'pending', message: 'Still checking...' }
      });
    }

  } catch (err) {
    console.error('Status error:', err);
    res.status(500).json({ success: false, message: 'Could not check payment status.' });
  }
});

// ── GET /api/payments/my/history ─────────────────────
router.get('/my/history', authMiddleware, (req, res) => {
  try {
    const db = getDb();
    const payments = db.prepare(`
      SELECT pay.*, o.total_price, p.title as product_title
      FROM payments pay
      JOIN orders o ON pay.order_id = o.id
      JOIN products p ON o.product_id = p.id
      WHERE pay.user_id = ?
      ORDER BY pay.created_at DESC
      LIMIT 50
    `).all(req.user.id);

    res.json({ success: true, data: payments });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not fetch payment history.' });
  }
});

module.exports = router;
