---
title: TagDrift
emoji: 📡
colorFrom: indigo
colorTo: green
sdk: docker
app_port: 7860
pinned: false
short_description: Free GA4, Meta Pixel, Consent Mode v2 & SEO Drift Monitor
---

# TagDrift — Free Tracking Pixel, Consent Mode v2 & SEO Drift Monitor

**TagDrift** is a free automated website telemetry and drift monitor built for Shopify stores, SaaS founders, developers, and marketing agencies.

## What It Checks (100% Free Open Access)
- **Live Marketing & Ad Tags:** Detects GA4 (`G-`), Google Tag Manager (`GTM-`), Google Ads (`AW-`), Meta Pixel, TikTok Pixel, LinkedIn Insight, PostHog, Plausible, Segment, Stripe.js, Shopify, and 10 major CMPs via live headless Chromium network interception.
- **Google Consent Mode v2 (`gcd` & `gcs`):** Decodes 10-char and 12-char extended GA4 `gcd` strings (e.g. `13r3r3r3r5`, `13l3l3l3l5l1`, `G100`–`G111`) + interactive free decoder at `/tools/gcd-decoder`.
- **Silent SEO Revenue Killers:** Continuous `/robots.txt` (`Disallow: /`), `<meta name="robots" content="noindex">`, `X-Robots-Tag`, canonical, OpenGraph `og:image`, and uncaught JS runtime error checks + instant tool at `/tools/robots-checker`.
- **Recurring Drift Alerts:** Private browser workspaces + passwordless email sign-in, baseline diffing (`Accept as Baseline`), and alerts via **Email (Resend), Slack, Discord, Zapier, and n8n**.
- **Official MCP Server:** Built-in Model Context Protocol server (`src/mcp/server.ts`) exposing `audit_website`, `decode_consent_mode`, `check_robots_noindex`, and `list_monitors_and_drift`.

## Environment Variables (Optional Space Secrets)
- `APP_URL` — Public Space URL (e.g., `https://<username>-tagdrift.hf.space`)
- `ADMIN_SECRET` — Secret key unlocking `/admin?secret=...` Founder Analytics & CSV exports
- `RESEND_API_KEY` + `EMAIL_FROM` — Enable live passwordless email sign-in & email drift alerts (3,000 free/month on Resend with verified domain)
- `SPONSOR_ENABLED=true`, `SPONSOR_TEXT`, `SPONSOR_URL` — Optional native sponsor banner once traffic grows
