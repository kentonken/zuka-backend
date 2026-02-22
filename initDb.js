// config/initDb.js
// Sets up the SQLite database with all tables for Zuka

const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = path.join(__dirname, '../zuka.db');

function initDb() {
  const db = new Database(DB_PATH);

  // Enable WAL mode for better performance
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  console.log('🗄️  Initializing Zuka database...');

  // ── USERS TABLE ──────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      phone       TEXT UNIQUE NOT NULL,
      password    TEXT NOT NULL,
      role        TEXT DEFAULT 'buyer',   -- 'buyer', 'seller', 'admin'
      momo_provider TEXT DEFAULT 'mtn',   -- 'mtn' or 'airtel'
      momo_number   TEXT,
      avatar      TEXT DEFAULT '👤',
      verified    INTEGER DEFAULT 0,      -- 0 = no, 1 = yes
      is_seller   INTEGER DEFAULT 0,
      balance     REAL DEFAULT 0.0,       -- earnings wallet
      created_at  TEXT DEFAULT (datetime('now')),
      updated_at  TEXT DEFAULT (datetime('now'))
    )
  `);

  // ── PRODUCTS TABLE ───────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id            TEXT PRIMARY KEY,
      seller_id     TEXT NOT NULL,
      title         TEXT NOT NULL,
      description   TEXT,
      price         REAL NOT NULL,
      old_price     REAL,
      category      TEXT NOT NULL,
      stock         INTEGER DEFAULT 1,
      location      TEXT,
      video_url     TEXT,
      image_url     TEXT,
      emoji         TEXT DEFAULT '📦',
      status        TEXT DEFAULT 'active',   -- 'active', 'sold_out', 'removed'
      views         INTEGER DEFAULT 0,
      likes         INTEGER DEFAULT 0,
      shares        INTEGER DEFAULT 0,
      created_at    TEXT DEFAULT (datetime('now')),
      updated_at    TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (seller_id) REFERENCES users(id)
    )
  `);

  // ── ORDERS TABLE ─────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id              TEXT PRIMARY KEY,
      buyer_id        TEXT NOT NULL,
      seller_id       TEXT NOT NULL,
      product_id      TEXT NOT NULL,
      quantity        INTEGER DEFAULT 1,
      unit_price      REAL NOT NULL,
      total_price     REAL NOT NULL,
      commission      REAL NOT NULL,       -- Zuka's 7% cut
      seller_earnings REAL NOT NULL,       -- what seller gets
      status          TEXT DEFAULT 'pending',
      -- Status: pending, payment_initiated, paid, processing, shipped, delivered, cancelled, refunded
      delivery_type   TEXT DEFAULT 'boda', -- 'boda', 'standard', 'pickup'
      delivery_address TEXT,
      payment_method  TEXT,               -- 'mtn', 'airtel'
      payment_ref     TEXT,               -- MoMo transaction reference
      payment_status  TEXT DEFAULT 'pending',
      notes           TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      updated_at      TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (buyer_id)   REFERENCES users(id),
      FOREIGN KEY (seller_id)  REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `);

  // ── PAYMENTS TABLE ───────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS payments (
      id              TEXT PRIMARY KEY,
      order_id        TEXT NOT NULL,
      user_id         TEXT NOT NULL,
      amount          REAL NOT NULL,
      provider        TEXT NOT NULL,        -- 'mtn' or 'airtel'
      phone_number    TEXT NOT NULL,
      external_ref    TEXT,                 -- MoMo reference ID
      status          TEXT DEFAULT 'pending',
      -- Status: pending, initiated, successful, failed, cancelled, timeout
      raw_response    TEXT,                 -- JSON string of provider response
      created_at      TEXT DEFAULT (datetime('now')),
      updated_at      TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id),
      FOREIGN KEY (user_id)  REFERENCES users(id)
    )
  `);

  // ── REVIEWS TABLE ────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS reviews (
      id          TEXT PRIMARY KEY,
      product_id  TEXT NOT NULL,
      reviewer_id TEXT NOT NULL,
      order_id    TEXT NOT NULL,
      rating      INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      comment     TEXT,
      created_at  TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (product_id)  REFERENCES products(id),
      FOREIGN KEY (reviewer_id) REFERENCES users(id),
      FOREIGN KEY (order_id)    REFERENCES orders(id)
    )
  `);

  // ── LIKES TABLE ──────────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS likes (
      user_id    TEXT NOT NULL,
      product_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, product_id),
      FOREIGN KEY (user_id)    REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `);

  // ── SAVED / WISHLIST TABLE ───────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS saved (
      user_id    TEXT NOT NULL,
      product_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, product_id),
      FOREIGN KEY (user_id)    REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `);

  // ── NOTIFICATIONS TABLE ──────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      type       TEXT NOT NULL,  -- 'order', 'payment', 'review', 'promo'
      title      TEXT NOT NULL,
      body       TEXT,
      read       INTEGER DEFAULT 0,
      data       TEXT,           -- JSON string for extra data
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  // ── INDEXES for performance ──────────────────────────
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_products_seller    ON products(seller_id);
    CREATE INDEX IF NOT EXISTS idx_products_category  ON products(category);
    CREATE INDEX IF NOT EXISTS idx_products_status    ON products(status);
    CREATE INDEX IF NOT EXISTS idx_orders_buyer       ON orders(buyer_id);
    CREATE INDEX IF NOT EXISTS idx_orders_seller      ON orders(seller_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status      ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_payments_order     ON payments(order_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
  `);

  console.log('✅ Database tables created successfully!');
  console.log('📍 Database location:', DB_PATH);

  db.close();
  return DB_PATH;
}

// Run directly or export
if (require.main === module) {
  initDb();
}

module.exports = { initDb, DB_PATH };
