# 🛍️ ZUKA BACKEND — Complete Setup Guide
## Uganda's Video Marketplace — Built to Make You Money

---

## ⚡ QUICK START (Get running in 5 minutes)

### Step 1 — Install Node.js
Download from: https://nodejs.org (choose LTS version)
Check it worked: open terminal and type `node --version`

### Step 2 — Set up the project
```bash
# Open terminal in the zuka-backend folder, then run:
npm install
```
This installs all dependencies (takes 1–2 minutes).

### Step 3 — Configure your environment
```bash
# Copy the example config file
cp .env.example .env
```
Open the `.env` file in any text editor and change these:
- `JWT_SECRET` → type any long random phrase (e.g. "zuka_my_super_secret_2024_uganda")
- Leave MTN/Airtel keys as-is for now (sandbox mode)

### Step 4 — Start the server
```bash
npm run dev
```
You should see:
```
🚀 Server running at: http://localhost:5000
✅ Ready to take orders!
```

**Your backend is now running!** 🎉

---

## 💳 MOBILE MONEY SETUP (The money-making part!)

### MTN Mobile Money API
1. Go to: https://momodeveloper.mtn.com
2. Click **"Sign Up"** and create a free developer account
3. Subscribe to the **"Collection"** product (for receiving payments)
4. Copy your **Subscription Key** → paste into `.env` as `MTN_SUBSCRIPTION_KEY`
5. Create an API User (follow their sandbox guide)
6. Copy **API User** and **API Key** → paste into `.env`

**When ready to go live:**
- Change `MTN_ENVIRONMENT=sandbox` to `MTN_ENVIRONMENT=mtnuganda`
- Use your production credentials from MTN

### Airtel Money API
1. Go to: https://developers.airtel.africa
2. Create account → Create an App
3. Copy **Client ID** and **Client Secret** → paste into `.env`

---

## 🌍 DEPLOY TO THE INTERNET (So anyone in Uganda can use it)

### Option A — Railway (RECOMMENDED, Free to start)
1. Go to https://railway.app and sign up with GitHub
2. Click **"New Project"** → **"Deploy from GitHub"**
3. Push your zuka-backend folder to GitHub first:
   ```bash
   git init
   git add .
   git commit -m "Zuka backend v1"
   git push
   ```
4. Railway auto-deploys it and gives you a URL like:
   `https://zuka-backend.railway.app`
5. Add your `.env` variables in Railway's dashboard under "Variables"

### Option B — Render (Also free)
1. Go to https://render.com
2. New → Web Service → Connect your GitHub repo
3. Build command: `npm install`
4. Start command: `npm start`
5. Add environment variables in Render dashboard

### Option C — Your own server (Best for Uganda!)
1. Get a cheap VPS from **Contabo** (~$5/month) or **Hetzner**
2. Install Ubuntu 22.04
3. Install Node.js: `curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install nodejs`
4. Copy your files, run `npm install`
5. Use **PM2** to keep it running:
   ```bash
   npm install -g pm2
   pm2 start server.js --name zuka
   pm2 startup  # auto-restart on reboot
   ```

---

## 📡 API REFERENCE — How to connect your app

### Base URL
```
http://localhost:5000   (development)
https://your-app.railway.app  (production)
```

### Authentication
All protected routes need this header:
```
Authorization: Bearer YOUR_JWT_TOKEN
```

### Register a new user
```
POST /api/auth/register
{
  "name": "John Musoke",
  "phone": "0771234567",
  "password": "mypassword",
  "momo_provider": "mtn"
}
```

### Login
```
POST /api/auth/login
{
  "phone": "0771234567",
  "password": "mypassword"
}
→ Returns { token, user }
```

### Browse products
```
GET /api/products?category=Fashion&sort=popular&page=1
GET /api/products?search=kitenge
GET /api/products/trending
```

### Post a product (sellers)
```
POST /api/products
Content-Type: multipart/form-data
{
  title, description, price, old_price,
  category, stock, location, emoji,
  video (file), image (file)
}
```

### Place an order
```
POST /api/orders
{
  "product_id": "xxx",
  "quantity": 1,
  "delivery_type": "boda",
  "delivery_address": "Kampala, Ntinda"
}
→ Returns order with pricing breakdown
```

### Pay with Mobile Money
```
POST /api/payments/initiate
{
  "order_id": "xxx",
  "phone_number": "0771234567",
  "provider": "mtn"
}
→ Customer gets a prompt on their phone
```

### Check if payment succeeded
```
GET /api/payments/PAYMENT_ID/status
→ Poll every 3 seconds until status = "successful"
```

---

## 💰 HOW ZUKA MAKES MONEY

Every time a buyer pays:
- **Buyer pays:** UGX 45,000
- **Zuka takes 7%:** UGX 3,150  ← YOUR REVENUE
- **Seller receives:** UGX 41,850

The commission is automatically calculated and tracked in the database.
You can change the rate in `.env` with `ZUKA_COMMISSION_RATE=0.07`

---

## 📊 YOUR REVENUE CALCULATOR

| Products Sold/Day | Avg Price | Daily Revenue (7%) |
|-------------------|-----------|-------------------|
| 10 sales          | UGX 50,000 | UGX 35,000        |
| 50 sales          | UGX 50,000 | UGX 175,000       |
| 100 sales         | UGX 50,000 | UGX 350,000       |
| 500 sales         | UGX 50,000 | UGX 1,750,000     |

**Get to 100 sales/day = over UGX 10M/month!** 🚀

---

## 🆘 TROUBLESHOOTING

**"Cannot find module" error:**
→ Run `npm install` again

**"Port already in use":**
→ Change PORT in `.env` to 5001 or 8000

**MTN payment not working:**
→ Make sure you're in sandbox mode first
→ Check your subscription key is correct
→ Test phone numbers for sandbox: 46733123450

**Database errors:**
→ Delete `zuka.db` file and restart — it will recreate automatically

---

## 📞 NEXT STEPS

1. ✅ Backend running locally
2. ✅ Connect your React frontend to `http://localhost:5000`
3. 🔜 Get MTN Developer account
4. 🔜 Test payments in sandbox
5. 🔜 Deploy to Railway
6. 🔜 Submit app to Play Store
7. 🔜 Start marketing in Kampala
8. 💰 MAKE MONEY!

---

*Built for Uganda 🇺🇬 — Zuka means "to emerge, to appear"*
*This is your time to emerge. Go build it.*
