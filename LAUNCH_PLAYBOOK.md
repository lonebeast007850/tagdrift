# TagDrift — Free-First Launch & Growth Playbook

TagDrift is a **100% Free-First** tracking pixel, Google Consent Mode v2 (`gcd`/`gcs`), and silent SEO drift monitor built to grow organic traffic first—then layer on sponsors/affiliates and Pro tiers once users love it.

## Hardened Production Architecture
- **Security:** SSRF redirect + `og:image` + Playwright route guard, zero client DOM XSS (`tdEsc`), 5-attempt OTP lockout, CSRF Origin verification, global CSP/HSTS/X-Frame-Options headers, non-root Docker `USER node`, `2 MB` fetch body cap, and `MAX_CONCURRENT_BROWSERS=1` concurrency semaphore.
- **Reliability:** Exponential backoff + outage alerting for dead URLs, 24h identical-alert deduplication, 1-click "Accept as Baseline", 1-click email Unsubscribe, and automatic 30-day DB pruning.
- **Observability:** Protected Founder `/admin?secret=YOUR_ADMIN_SECRET` dashboard + Waitlist & Users CSV exports.

---

## 4 Steps to Launch Live (~25 Minutes)

### Step 1: Deploy on Fly.io 1GB (~$7/mo — Best for Headless Chromium)
*(Headless Chromium needs >= 1GB RAM; avoid 512MB hobby containers.)*
```bash
fly launch --no-deploy
fly volumes create tagdrift_data --region iad --size 1
fly secrets set \
  APP_URL=https://your-domain.com \
  ADMIN_SECRET=$(openssl rand -hex 24) \
  RESEND_API_KEY=re_your_key \
  EMAIL_FROM="TagDrift <alerts@your-domain.com>"
fly deploy
```

### Step 2: Verify Your Domain in Resend (Free 3,000 Emails/Month)
1. Create a free account at `resend.com` and add your custom domain DNS records (SPF/DKIM).
2. Set `RESEND_API_KEY=re_...` and `EMAIL_FROM="TagDrift <alerts@your-domain.com>"`.
3. *(Important: Resend's default `onboarding@resend.dev` only delivers to your own account email—domain verification is required before external users can sign in or receive drift alerts.)*

### Step 3: Submit to Google Search Console & Grow Free Traffic
1. Submit `https://your-domain.com/sitemap.xml` in Google Search Console.
2. Check your live Founder metrics anytime at `https://your-domain.com/admin?secret=YOUR_ADMIN_SECRET`.
3. Share genuine free utility posts (no spam):
   - Free `/tools/gcd-decoder` in `r/GoogleAnalytics`, `r/adops`, `r/GoogleTagManager`, `r/PPC`
   - Free `/tools/robots-checker` and instant site audit in `r/Shopify`, `r/microsaas`, `r/webdev`, and Indie Hackers.

### Step 4: Monetize Once Traffic Arrives
1. **Sponsors / Affiliates (Zero Paywall):** Set `SPONSOR_ENABLED=true`, `SPONSOR_TEXT=...`, and `SPONSOR_URL=...` to activate the clean native sponsor bar.
2. **Future Pro / Agency Tier (India-Friendly):** Once you see 50+ active users and EU-region/hourly demand in `/admin`, connect an India-friendly Merchant of Record (**Dodo Payments**, **Paddle**, or **Lemon Squeezy**) to accept global USD subscriptions with automatic tax handling and Indian bank payouts.

---

## Local Commands
```bash
npm run build      # Compile TypeScript -> dist/
npm test           # Run full automated security & BA test suite
npm start          # Start server locally at http://localhost:3456
npm run mcp:dist   # Start stdio MCP server
```
