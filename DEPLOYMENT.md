# Indiecator Deployment Guide

Complete guide to deploy Indiecator with:

- **Backend API** on VPS (api.indiecator.com)
- **Frontend** on Cloudflare Pages (indiecator.com)
- **Live Stripe** integration

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [VPS Setup (Backend)](#vps-setup-backend)
3. [Cloudflare Pages Setup (Frontend)](#cloudflare-pages-setup-frontend)
4. [Stripe Configuration](#stripe-configuration)
5. [Testing the Deployment](#testing-the-deployment)
6. [Maintenance & Troubleshooting](#maintenance--troubleshooting)

---

## Prerequisites

Before starting, ensure you have:

- [ ] A VPS (Ubuntu 22.04 LTS recommended) with root access
- [ ] Domain `api.indiecator.com` pointing to your VPS IPv4
- [ ] Domain `indiecator.com` (or subdomain) for frontend
- [ ] Cloudflare account
- [ ] Stripe account with API access
- [ ] SSH access to your VPS

---

## VPS Setup (Backend)

### Step 1: Initial Server Setup

SSH into your VPS:

```bash
ssh root@your-vps-ip
```

Update system and install essential tools:

```bash
apt update && apt upgrade -y
apt install -y curl wget git ufw nginx
```

**Important:** If you see "Pending kernel upgrade!" message, reboot the server:

```bash
reboot
```

Then SSH back in after ~30 seconds:

```bash
ssh root@your-vps-ip
```

### Step 2: Create Non-Root User (Recommended)

```bash
adduser indiecator
usermod -aG sudo indiecator
su - indiecator
```

### Step 3: Install Node.js 20.x

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v  # Should show v20.x.x
npm -v
```

### Step 4: Install PostgreSQL

```bash
sudo apt install -y postgresql postgresql-contrib
sudo systemctl start postgresql
sudo systemctl enable postgresql
```

Create database and user:

```bash
sudo -u postgres psql
```

In PostgreSQL prompt:

```sql
CREATE USER indiecator WITH PASSWORD 'your-secure-password-here';
CREATE DATABASE indiecator_prod OWNER indiecator;
GRANT ALL PRIVILEGES ON DATABASE indiecator_prod TO indiecator;
\q
```

### Step 5: Install PM2 (Process Manager)

```bash
sudo npm install -g pm2
```

### Step 6: Clone and Setup Application

```bash
cd ~
git clone https://github.com/YOUR_USERNAME/indiecator_project.git
cd indiecator_project/server
npm install
```

### Step 7: Create Environment File

```bash
nano .env
```

Add the following (replace with your actual values):

```env
# Server Configuration
NODE_ENV=production
PORT=3001

# Database (PostgreSQL)
DATABASE_URL="postgresql://indiecator:your-secure-password-here@localhost:5432/indiecator_prod"

# Frontend URL (for CORS)
FRONTEND_URL=https://indiecator.com

# Stripe Configuration
STRIPE_SECRET_KEY=sk_live_REDACTED
STRIPE_WEBHOOK_SECRET=whsec_REDACTED
STRIPE_CLIENT_ID=ca_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx
STRIPE_REDIRECT_URI=https://api.indiecator.com/api/integrations/callback

# Admin API Key (generate a random string)
ADMIN_API_KEY=your-random-admin-key-here

# Enable scheduled daily sync
ENABLE_CRON=true
```

Save and exit (`Ctrl+X`, `Y`, `Enter`).

### Step 8: Run Database Migrations

```bash
npx prisma migrate deploy
npx prisma generate
```

### Step 9: Start Application with PM2

```bash
pm2 start src/index.js --name indiecator-api
pm2 save
pm2 startup  # Follow the printed instructions
```

Verify it's running:

```bash
pm2 status
pm2 logs indiecator-api
```

### Step 10: Configure Nginx as Reverse Proxy

Create Nginx config:

```bash
sudo nano /etc/nginx/sites-available/api.indiecator.com
```

Add:

```nginx
server {
    listen 80;
    server_name api.indiecator.com;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;

        # Important for Stripe webhooks
        proxy_buffering off;
        proxy_request_buffering off;
    }
}
```

Enable the site:

```bash
sudo ln -s /etc/nginx/sites-available/api.indiecator.com /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### Step 11: Install SSL Certificate (Let's Encrypt)

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d api.indiecator.com
```

Follow the prompts. Choose to redirect HTTP to HTTPS.

### Step 12: Configure Firewall

```bash
sudo ufw allow ssh
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

### Step 13: Verify Backend is Running

```bash
curl https://api.indiecator.com/health
```

Should return:

```json
{ "status": "healthy", "database": "connected", "timestamp": "..." }
```

---

## Cloudflare Pages Setup (Frontend)

### Step 1: Update Frontend API URL

Before deploying, update the frontend to use environment variables.

Edit `client/hooks/use-dashboard-data.ts`:

Replace all occurrences of:

```typescript
http://localhost:3001
```

With:

```typescript
process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
```

For example, line 61-63 should become:

```typescript
const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

const [summaryRes, historyRes, transactionsRes] = await Promise.all([
  fetch(`${apiUrl}/api/metrics/${projectId}/summary`),
  fetch(
    `${apiUrl}/api/metrics/${projectId}?startDate=${start.toISOString()}&endDate=${end.toISOString()}`
  ),
  fetch(`${apiUrl}/api/transactions/recent/${projectId}`),
]);
```

### Step 2: Push to GitHub

Commit and push the frontend changes:

```bash
cd client
git add .
git commit -m "Add API URL environment variable"
git push origin main
```

### Step 3: Create Cloudflare Pages Project

1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com)
2. Navigate to **Workers & Pages** > **Create application** > **Pages**
3. Connect your GitHub repository
4. Select the repository containing your project

### Step 4: Configure Build Settings

Cloudflare will auto-detect Next.js and configure SSR/Edge deployment:

| Setting                    | Value                             |
| -------------------------- | --------------------------------- |
| **Framework preset**       | Next.js                           |
| **Root directory**         | `client`                          |
| **Build command**          | `npx @cloudflare/next-on-pages@1` |
| **Build output directory** | `.vercel/output/static`           |

> **Note:** These values are auto-filled when you select Next.js. Keep them as-is for SSR/Edge deployment.

### Step 5: Set Environment Variables

Expand **Environment variables (advanced)** and add:

| Variable Name         | Value                        |
| --------------------- | ---------------------------- |
| `NEXT_PUBLIC_API_URL` | `https://api.indiecator.com` |
| `NODE_VERSION`        | `20`                         |

### Step 6: Deploy

Click **Save and Deploy**. Cloudflare will build your Next.js app and run it on their Edge network with SSR capabilities.

### Step 7: Set Custom Domain (Optional)

1. Go to your Pages project > **Custom domains**
2. Add `indiecator.com` or your preferred domain
3. Follow DNS setup instructions

---

## Stripe Configuration

### Step 1: Get API Keys

1. Go to [Stripe Dashboard](https://dashboard.stripe.com)
2. Navigate to **Developers** > **API keys**
3. Copy the **Secret key** (starts with `sk_live_`)
4. Update your VPS `.env` file with `STRIPE_SECRET_KEY`

### Step 2: Set Up Stripe Connect (OAuth)

1. Go to **Settings** > **Connect** > **Platform settings**
2. Configure OAuth:
   - **Redirect URI**: `https://api.indiecator.com/api/integrations/callback`
3. Copy the **Client ID** (starts with `ca_`)
4. Update your VPS `.env` file with `STRIPE_CLIENT_ID`

### Step 3: Create Webhook Endpoint

1. Go to **Developers** > **Webhooks**
2. Click **Add endpoint**
3. Configure:
   - **Endpoint URL**: `https://api.indiecator.com/api/webhooks/stripe`
   - **Events to send**: Select these events:
     - `customer.created`
     - `customer.updated`
     - `customer.deleted`
     - `customer.subscription.created`
     - `customer.subscription.updated`
     - `customer.subscription.deleted`
     - `invoice.paid`
     - `invoice.payment_failed`
     - `charge.succeeded`
     - `charge.refunded`
     - `payment_intent.succeeded`
4. Click **Add endpoint**
5. Click on the endpoint to reveal the **Signing secret** (starts with `whsec_`)
6. Update your VPS `.env` file with `STRIPE_WEBHOOK_SECRET`

### Step 4: Restart the API Server

After updating `.env`:

```bash
pm2 restart indiecator-api
```

### Step 5: Test Webhook

In Stripe Dashboard, click **Send test webhook** to verify the connection.

Check logs:

```bash
pm2 logs indiecator-api --lines 50
```

---

## Testing the Deployment

### 1. Test API Health

```bash
curl https://api.indiecator.com/health
```

Expected response:

```json
{ "status": "healthy", "database": "connected", "timestamp": "..." }
```

### 2. Test Frontend

Visit `https://indiecator.com` (or your Cloudflare Pages URL) and verify:

- Page loads without errors
- Dashboard shows (may be empty without data)

### 3. Connect Your Stripe Account

1. Create a test user/project in the database:

```bash
ssh indiecator@your-vps-ip
cd ~/indiecator_project/server
node seed.js  # Or create manually
```

2. Visit your frontend and connect Stripe via OAuth flow

### 4. Run Initial Backfill

After connecting Stripe, trigger the backfill:

```bash
curl -X POST https://api.indiecator.com/api/integrations/INTEGRATION_ID/backfill \
  -H "Content-Type: application/json"
```

Or from the VPS directly:

```bash
cd ~/indiecator_project/server
node -e "
const backfill = require('./src/services/backfill');
backfill.runBackfill('YOUR_INTEGRATION_ID').then(console.log);
"
```

### 5. Verify Data

Check metrics endpoint:

```bash
curl https://api.indiecator.com/api/metrics/YOUR_PROJECT_ID/summary
```

---

## Maintenance & Troubleshooting

### View Logs

```bash
pm2 logs indiecator-api
pm2 logs indiecator-api --lines 100  # Last 100 lines
```

### Restart Application

```bash
pm2 restart indiecator-api
```

### Update Application

```bash
cd ~/indiecator_project
git pull origin main
cd server
npm install
npx prisma migrate deploy
pm2 restart indiecator-api
```

### Check Database

```bash
sudo -u postgres psql -d indiecator_prod -c "SELECT COUNT(*) FROM \"Subscription\";"
```

### Common Issues

#### 1. CORS Errors

Ensure `FRONTEND_URL` in `.env` matches exactly your frontend URL (including https).

#### 2. Webhook Signature Verification Failed

- Verify `STRIPE_WEBHOOK_SECRET` is correct
- Ensure Nginx is not buffering/modifying request body:
  ```nginx
  proxy_buffering off;
  proxy_request_buffering off;
  ```

#### 3. Database Connection Failed

Check PostgreSQL is running:

```bash
sudo systemctl status postgresql
```

Test connection:

```bash
psql "postgresql://indiecator:password@localhost:5432/indiecator_prod"
```

#### 4. SSL Certificate Renewal

Certbot auto-renews, but you can test:

```bash
sudo certbot renew --dry-run
```

### Monitoring

Set up PM2 monitoring:

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 7
```

---

## Environment Variables Summary

### Backend (VPS `.env`)

| Variable                | Description                   | Example                                                |
| ----------------------- | ----------------------------- | ------------------------------------------------------ |
| `NODE_ENV`              | Environment mode              | `production`                                           |
| `PORT`                  | API server port               | `3001`                                                 |
| `DATABASE_URL`          | PostgreSQL connection         | `postgresql://user:pass@localhost:5432/db`             |
| `FRONTEND_URL`          | Frontend URL for CORS         | `https://indiecator.com`                               |
| `STRIPE_SECRET_KEY`     | Stripe API secret key         | `sk_live_xxx`                                          |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret | `whsec_xxx`                                            |
| `STRIPE_CLIENT_ID`      | Stripe Connect client ID      | `ca_xxx`                                               |
| `STRIPE_REDIRECT_URI`   | OAuth callback URL            | `https://api.indiecator.com/api/integrations/callback` |
| `ADMIN_API_KEY`         | Admin endpoint protection     | `random-string`                                        |
| `ENABLE_CRON`           | Enable scheduled sync         | `true`                                                 |

### Frontend (Cloudflare Pages)

| Variable              | Description               | Example                      |
| --------------------- | ------------------------- | ---------------------------- |
| `NEXT_PUBLIC_API_URL` | Backend API URL           | `https://api.indiecator.com` |
| `NODE_VERSION`        | Node.js version for build | `20`                         |

---

## Quick Reference Commands

```bash
# SSH to VPS
ssh indiecator@api.indiecator.com

# View API logs
pm2 logs indiecator-api

# Restart API
pm2 restart indiecator-api

# Check API status
pm2 status

# Update and deploy
git pull && npm install && npx prisma migrate deploy && pm2 restart indiecator-api

# Test health
curl https://api.indiecator.com/health

# Run manual daily sync
curl -X POST https://api.indiecator.com/api/admin/daily-sync \
  -H "apiKey: YOUR_ADMIN_API_KEY"
```

---

## Security Checklist

- [ ] Changed default PostgreSQL password
- [ ] Set strong `ADMIN_API_KEY`
- [ ] UFW firewall enabled
- [ ] SSL certificate installed
- [ ] Non-root user for application
- [ ] Stripe keys are live (not test)
- [ ] Webhook secret is set
- [ ] CORS properly configured
