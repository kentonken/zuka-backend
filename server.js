// server.js
// ═══════════════════════════════════════════════════
//  ZUKA BACKEND — Uganda's Video Marketplace API
//  Built with Node.js + Express + SQLite
// ═══════════════════════════════════════════════════

require('dotenv').config();

const express    = require('express');
const cors       = require('cors');
const helmet     = require('helmet');
const path       = require('path');
const rateLimit  = require('express-rate-limit');

// Auto-initialize database on startup
const { initDb } = require('./config/initDb');
initDb();

const app  = express();
const PORT = process.env.PORT || 5000;

// ── Security middleware ──────────────────────────────
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

// ── CORS ─────────────────────────────────────────────
app.use(cors({
  origin: [
    process.env.FRONTEND_URL || 'http://localhost:3000',
    'http://localhost:5173',   // Vite dev server
    'http://localhost:19006',  // Expo mobile
    /\.railway\.app$/,         // Railway deployment
    /\.vercel\.app$/,          // Vercel deployment
    /\.netlify\.app$/,         // Netlify deployment
  ],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-User-Id'],
  credentials: true,
}));

// ── Rate limiting — prevent abuse ────────────────────
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 minutes
  max: 200,
  message: { success: false, message: 'Too many requests. Please wait a moment.' }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,  // Stricter for login/register
  message: { success: false, message: 'Too many login attempts. Please wait 15 minutes.' }
});

app.use('/api/', generalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// ── Body parsers ─────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── Static files (videos, images uploads) ───────────
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ── Health check ─────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: '🛍️ Zuka API is running!',
    version: '1.0.0',
    built: 'Uganda 🇺🇬',
    endpoints: {
      auth:          '/api/auth',
      products:      '/api/products',
      orders:        '/api/orders',
      payments:      '/api/payments',
      notifications: '/api/notifications',
    }
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// ── Routes ───────────────────────────────────────────
app.use('/api/auth',          require('./routes/auth'));
app.use('/api/products',      require('./routes/products'));
app.use('/api/orders',        require('./routes/orders'));
app.use('/api/payments',      require('./routes/payments'));
app.use('/api/notifications', require('./routes/notifications'));

// ── 404 Handler ──────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.method} ${req.path} not found.`
  });
});

// ── Global error handler ─────────────────────────────
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    message: process.env.NODE_ENV === 'development'
      ? err.message
      : 'Something went wrong on our end. Please try again.'
  });
});

// ── Start server ─────────────────────────────────────
app.listen(PORT, () => {
  console.log('\n════════════════════════════════════════');
  console.log('🛍️  ZUKA BACKEND — Uganda\'s Video Market');
  console.log('════════════════════════════════════════');
  console.log(`🚀 Server running at: http://localhost:${PORT}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`💰 Commission rate: ${(parseFloat(process.env.ZUKA_COMMISSION_RATE || 0.07) * 100)}%`);
  console.log('════════════════════════════════════════');
  console.log('\n📡 Available API routes:');
  console.log('  POST   /api/auth/register         → Create account');
  console.log('  POST   /api/auth/login             → Sign in');
  console.log('  GET    /api/auth/me                → My profile');
  console.log('  GET    /api/products               → Browse products');
  console.log('  POST   /api/products               → Post a product');
  console.log('  POST   /api/products/:id/like      → Like a product');
  console.log('  POST   /api/orders                 → Place an order');
  console.log('  GET    /api/orders/my              → My purchases');
  console.log('  GET    /api/orders/selling         → My sales');
  console.log('  POST   /api/payments/initiate      → Pay with MoMo');
  console.log('  GET    /api/payments/:id/status    → Check payment');
  console.log('\n✅ Ready to take orders!\n');
});

module.exports = app;
