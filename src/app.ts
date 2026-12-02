import crypto from 'node:crypto';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { createCheckoutForPlan, handleStripeWebhookEvent, isStripeLive } from './billing/stripe.js';
import {
  countWaitlistEmails,
  createLoginChallenge,
  createMonitor,
  createUserSession,
  deleteMonitor,
  deleteSession,
  exportUsersCsv,
  exportWaitlistCsv,
  getAdminStats,
  getAudit,
  getLatestAuditIdForHost,
  getUserById,
  getUserBySessionToken,
  getWorkspaceIdByApiKey,
  getWorkspacePlan,
  listDriftEvents,
  listMonitors,
  listRecentAudits,
  mergeGuestWorkspaceIntoUser,
  pauseMonitorByUnsubscribeToken,
  saveAudit,
  saveWaitlistEmail,
  setMonitorBaseline,
  trackEvent,
  updateMonitorSettings,
  verifyLoginCode,
  verifyMagicToken,
} from './db/database.js';
import { detectLocalBrowserExecutable, getScannerQueueStats, runSiteAudit } from './engine/auditEngine.js';
import { decodeConsentMode, extractConsentParamsFromInput } from './engine/consentDecoder.js';
import { detectDrift } from './engine/driftDetector.js';
import { isEmailLive, sendLoginVerificationEmail } from './engine/emailAlerts.js';
import { fetchAndCheckRobots } from './engine/robotsChecker.js';
import { runMonitorCheckNow, runSimulatedDriftTest } from './engine/scheduler.js';
import { extractSeoFromHtml } from './engine/tagParser.js';
import { readTextLimited, safeFetch, validatePublicUrl } from './engine/urlGuard.js';
import type { AuthUser } from './types.js';
import {
  renderAdminPage,
  renderComparePage,
  renderDashboardPage,
  renderGcdDecoderPage,
  renderHomePage,
  renderIntegrationPage,
  renderLoginPage,
  renderNotFoundPage,
  renderPrivacyPage,
  renderReportPage,
  renderRobotsCheckerPage,
  renderTermsPage,
  renderUnsubscribePage,
} from './web/pages.js';
import { COMPARE_PAGES, INTEGRATION_PAGES } from './web/seoData.js';

const auditRequestSchema = z.object({
  url: z.string().min(1).max(2048),
  mode: z.enum(['browser', 'fast']).optional().default('browser'),
});

const optionalEmailSchema = z
  .string()
  .trim()
  .max(255)
  .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
    message: 'Please enter a valid alert email address',
  })
  .nullable()
  .optional();

const createMonitorSchema = z.object({
  name: z.string().max(120).optional().default(''),
  url: z.string().min(1).max(2048),
  intervalMinutes: z.number().int().min(60).max(43200).optional().default(1440),
  webhookUrl: z.string().max(2048).nullable().optional(),
  webhookType: z.enum(['slack', 'discord', 'generic']).optional().default('generic'),
  emailTarget: optionalEmailSchema,
  scanMode: z.enum(['browser', 'fast']).optional().default('browser'),
  baselineAuditId: z.string().nullable().optional(),
  runInitialCheck: z.boolean().optional().default(false),
});

const updateMonitorSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  webhookUrl: z.string().max(2048).nullable().optional(),
  webhookType: z.enum(['slack', 'discord', 'generic']).optional(),
  emailTarget: optionalEmailSchema,
  intervalMinutes: z.number().int().min(60).max(43200).optional(),
  active: z.boolean().optional(),
});

// Memory-bounded rate limiters (evict oldest entries when map exceeds 5000 keys)
const auditRateMap = new Map<string, number[]>();
const robotsRateMap = new Map<string, number[]>();
const domainCooldownMap = new Map<string, number>();
const authRequestRateMap = new Map<string, number[]>();
const authVerifyRateMap = new Map<string, number[]>();
const monitorRateMap = new Map<string, number[]>();
const simulateRateMap = new Map<string, number[]>();
const waitlistRateMap = new Map<string, number[]>();

function checkSlidingLimit(map: Map<string, number[]>, key: string, maxHits: number, windowMs: number): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  if (map.size > 5000) {
    for (const [k, ts] of map.entries()) {
      const fresh = ts.filter((t) => t > cutoff);
      if (fresh.length === 0) map.delete(k);
    }
  }
  const arr = (map.get(key) ?? []).filter((t) => t > cutoff);
  if (arr.length >= maxHits) return false;
  arr.push(now);
  map.set(key, arr);
  return true;
}

function checkDomainCooldown(hostname: string, cooldownMs = 20_000): number {
  const key = hostname.toLowerCase();
  const now = Date.now();
  if (domainCooldownMap.size > 5000) {
    for (const [k, ts] of domainCooldownMap.entries()) {
      if (now - ts > cooldownMs) domainCooldownMap.delete(k);
    }
  }
  const last = domainCooldownMap.get(key) ?? 0;
  const remaining = cooldownMs - (now - last);
  if (remaining > 0) return Math.ceil(remaining / 1000);
  domainCooldownMap.set(key, now);
  return 0;
}

/**
 * Trusted client IP extractor: prefers non-spoofable platform proxy headers (Fly/Cloudflare)
 * or rightmost X-Forwarded-For hop rather than spoofable X-Forwarded-For[0].
 */
function getClientIp(c: Context): string {
  const flyIp = c.req.header('fly-client-ip')?.trim();
  if (flyIp) return flyIp;
  const cfIp = c.req.header('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const xff = c.req.header('x-forwarded-for');
  if (xff) {
    const parts = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return 'local';
}

interface AuthContext {
  currentUser: AuthUser | null;
  workspaceId: string;
  guestWorkspaceId: string | undefined;
  viaApiKey: boolean;
}

function resolveAuthContext(c: Context, ensureGuestCookie = true): AuthContext {
  // 1. Check programmatic CI/CD / n8n `x-api-key` header first!
  const apiKeyHeader = c.req.header('x-api-key')?.trim();
  if (apiKeyHeader) {
    const apiWorkspaceId = getWorkspaceIdByApiKey(apiKeyHeader);
    if (apiWorkspaceId) {
      const user = apiWorkspaceId.startsWith('usr_') ? getUserById(apiWorkspaceId) : null;
      return {
        currentUser: user,
        workspaceId: apiWorkspaceId,
        guestWorkspaceId: undefined,
        viaApiKey: true,
      };
    }
  }

  // 2. Check signed-in HttpOnly session cookie
  const sessionToken = getCookie(c, 'td_session');
  const currentUser = getUserBySessionToken(sessionToken);
  const existingGuest = getCookie(c, 'td_ws');
  const validGuest = existingGuest && /^ws_[a-f0-9]{24}$/.test(existingGuest) ? existingGuest : undefined;

  if (currentUser) {
    return {
      currentUser,
      workspaceId: currentUser.id,
      guestWorkspaceId: validGuest,
      viaApiKey: false,
    };
  }

  if (validGuest) {
    return {
      currentUser: null,
      workspaceId: validGuest,
      guestWorkspaceId: validGuest,
      viaApiKey: false,
    };
  }

  const freshGuest = `ws_${crypto.randomBytes(12).toString('hex')}`;
  if (ensureGuestCookie) {
    const isHttps =
      c.req.url.startsWith('https://') ||
      c.req.header('x-forwarded-proto') === 'https' ||
      process.env.NODE_ENV === 'production';
    const isHfSpace = Boolean(process.env.SPACE_ID);
    setCookie(c, 'td_ws', freshGuest, {
      httpOnly: true,
      sameSite: isHfSpace ? 'None' : 'Lax',
      secure: isHttps || isHfSpace,
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return {
    currentUser: null,
    workspaceId: freshGuest,
    guestWorkspaceId: freshGuest,
    viaApiKey: false,
  };
}

function establishSessionForUser(c: Context, user: AuthUser): void {
  const guestWs = getCookie(c, 'td_ws');
  mergeGuestWorkspaceIntoUser(guestWs, user.id);
  const { sessionToken } = createUserSession(user.id);
  const isHttps =
    c.req.url.startsWith('https://') ||
    c.req.header('x-forwarded-proto') === 'https' ||
    process.env.NODE_ENV === 'production';
  const isHfSpace = Boolean(process.env.SPACE_ID);
  setCookie(c, 'td_session', sessionToken, {
    httpOnly: true,
    sameSite: isHfSpace ? 'None' : 'Lax',
    secure: isHttps || isHfSpace,
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
}

function isAuthorizedAdmin(c: Context): { ok: boolean; querySuffix: string } {
  const configured = process.env.ADMIN_SECRET?.trim();
  if (!configured || configured.length < 8) {
    return { ok: false, querySuffix: '' };
  }
  const headerSecret = c.req.header('x-admin-secret')?.trim();
  const querySecret = c.req.query('secret')?.trim();
  const candidate = headerSecret || querySecret || '';
  if (!candidate || candidate.length !== configured.length) {
    return { ok: false, querySuffix: '' };
  }
  const matched = crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(configured));
  return {
    ok: matched,
    querySuffix: matched && querySecret ? `?secret=${encodeURIComponent(querySecret)}` : '',
  };
}

export function createApp(customAppUrl?: string): Hono {
  const app = new Hono();
  const getAppUrl = (cUrl?: string): string => {
    if (customAppUrl) return customAppUrl.replace(/\/$/, '');
    if (process.env.APP_URL) return process.env.APP_URL.trim().replace(/\/$/, '');
    if (process.env.RENDER_EXTERNAL_URL) return process.env.RENDER_EXTERNAL_URL.trim().replace(/\/$/, '');
    if (process.env.SPACE_HOST) return `https://${process.env.SPACE_HOST}`;
    if (cUrl) {
      try {
        return new URL(cUrl).origin;
      } catch {
        // fallback
      }
    }
    return `http://localhost:${process.env.PORT ?? 3456}`;
  };

  // --- Global Security Headers Middleware ---
  app.use('*', async (c, next) => {
    await next();
    const isHfSpace = Boolean(process.env.SPACE_ID);
    const frameAncestors = isHfSpace ? "frame-ancestors 'self' https://huggingface.co" : "frame-ancestors 'none'";
    c.header('X-Content-Type-Options', 'nosniff');
    if (!isHfSpace) {
      c.header('X-Frame-Options', 'DENY');
    }
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; ${frameAncestors}; base-uri 'self'; form-action 'self'`
    );
    if (process.env.NODE_ENV === 'production' || c.req.url.startsWith('https://')) {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  });

  // --- CSRF Origin Verification on State-Changing API Requests ---
  app.use('/api/*', async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method === 'POST' || method === 'PATCH' || method === 'DELETE' || method === 'PUT') {
      // Exempt Stripe webhooks and explicit x-api-key server-to-server calls
      if (c.req.path !== '/api/billing/webhook' && !c.req.header('x-api-key')) {
        const origin = c.req.header('origin');
        if (origin) {
          try {
            const reqHost = new URL(c.req.url).host;
            const appHost = new URL(getAppUrl(c.req.url)).host;
            const originHost = new URL(origin).host;
            if (originHost !== reqHost && originHost !== appHost) {
              return c.json({ error: 'Cross-origin request blocked (CSRF protection).' }, 403);
            }
          } catch {
            return c.json({ error: 'Invalid Origin header.' }, 403);
          }
        }
      }
    }
    await next();
  });

  // --- Branded SVG Favicon, OG Image, Health & SEO Discovery ---
  app.get('/favicon.ico', (c) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#6366f1"/><stop offset="100%" stop-color="#3ecf8e"/></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#g)"/><polyline points="26 16 21 16 18 25 13 7 10 16 6 16" fill="none" stroke="#08090a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return c.body(svg, 200, {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
    });
  });

  app.get('/og-image.svg', (c) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="glow" cx="50%" cy="10%" r="70%">
      <stop offset="0%" stop-color="#6366f1" stop-opacity="0.35"/>
      <stop offset="55%" stop-color="#3ecf8e" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#08090a" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="badge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#3ecf8e"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="#08090a"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <rect x="64" y="64" width="1072" height="502" rx="28" fill="#101219" stroke="rgba(255,255,255,0.12)" stroke-width="2"/>
  <rect x="112" y="118" width="52" height="52" rx="14" fill="url(#badge)"/>
  <polyline points="154 144 146 144 141 159 133 129 128 144 122 144" fill="none" stroke="#08090a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="182" y="154" fill="#f7f8f8" font-family="Inter,system-ui,sans-serif" font-size="32" font-weight="700">TagDrift</text>
  <rect x="330" y="126" width="110" height="34" rx="17" fill="rgba(62,207,142,0.16)" stroke="rgba(62,207,142,0.4)"/>
  <text x="385" y="149" text-anchor="middle" fill="#6ee7b7" font-family="monospace" font-size="16" font-weight="700">100% FREE</text>
  <text x="112" y="274" fill="#ffffff" font-family="Inter,system-ui,sans-serif" font-size="60" font-weight="700">Catch tracking &amp; SEO drift</text>
  <text x="112" y="346" fill="#ffffff" font-family="Inter,system-ui,sans-serif" font-size="60" font-weight="700">before revenue drops.</text>
  <text x="112" y="424" fill="#9ca3af" font-family="Inter,system-ui,sans-serif" font-size="26">Live Chromium audits for GA4, Meta Pixel, Google Consent Mode v2 (gcd/gcs),</text>
  <text x="112" y="462" fill="#9ca3af" font-family="Inter,system-ui,sans-serif" font-size="26">and accidental robots.txt / noindex leaks — with Email, Slack &amp; Discord alerts.</text>
</svg>`;
    return c.body(svg, 200, {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
    });
  });

  app.get('/api/health', (c) => {
    return c.json({
      status: 'ok',
      service: 'tagdrift',
      browserAvailable: Boolean(detectLocalBrowserExecutable()),
      scannerQueue: getScannerQueueStats(),
      emailLive: isEmailLive(),
      stripeLive: isStripeLive(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/robots.txt', (c) => {
    const base = getAppUrl(c.req.url).replace(/\/$/, '');
    return c.text(
      `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /auth/\nDisallow: /admin\nDisallow: /dashboard\n\nSitemap: ${base}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (c) => {
    const base = getAppUrl(c.req.url).replace(/\/$/, '');
    const urls = [
      '/',
      '/tools/gcd-decoder',
      '/tools/robots-checker',
      '/privacy',
      '/terms',
      ...INTEGRATION_PAGES.map((p) => `/integrations/${p.slug}`),
      ...COMPARE_PAGES.map((p) => `/compare/${p.slug}`),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${base}${u}</loc></url>`).join('\n')}
</urlset>`;
    return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8' });
  });

  app.get('/llms.txt', (c) => {
    const base = getAppUrl(c.req.url).replace(/\/$/, '');
    const body = `# TagDrift
> Free Automated Tracking Pixel, Google Consent Mode v2 (gcd/gcs), and Silent SEO Drift Monitor for Shopify stores, agencies, and SaaS teams.

## Core Capabilities
- Live headless Chromium & fast HTTP audits detecting GA4, Google Tag Manager (GTM), Meta Pixel, TikTok Pixel, LinkedIn Insight, PostHog, Plausible, Stripe.js, and 10 major CMPs.
- Google Consent Mode v2 (gcd & gcs) decoder (including 12-char extended formats) and post-Accept banner test to catch G100 stuck-denied bugs and pre-consent GDPR ad pixel leaks.
- Continuous robots.txt Disallow: / and accidental meta noindex / X-Robots-Tag monitoring.
- Passwordless email sign-in (magic link + 6-digit code), CI/CD x-api-key triggers, plus Email, Slack, Discord, Zapier, and n8n drift alerts.
- Official Model Context Protocol (MCP) server exposing audit_website, decode_consent_mode, check_robots_noindex, and list_monitors_and_drift.

## Access
- 100% Free during open access: Unlimited instant single-URL audits, shareable reports, Consent Mode v2 GCD decoder, robots.txt & noindex checker, recurring monitors, and official MCP server.

## Key URLs
- Instant Audit Tool: ${base}/
- Free Google Consent Mode v2 GCD Decoder: ${base}/tools/gcd-decoder
- Free robots.txt & noindex Checker: ${base}/tools/robots-checker
- Shopify Integration: ${base}/integrations/shopify
- Google Tag Manager Integration: ${base}/integrations/google-tag-manager
- TagDrift vs ObservePoint: ${base}/compare/observepoint
`;
    return c.text(body);
  });

  // --- Founder Admin Cockpit & CSV Exports (Protected by ADMIN_SECRET) ---
  app.get('/admin', (c) => {
    const auth = isAuthorizedAdmin(c);
    if (!auth.ok) {
      return c.html(renderNotFoundPage({ appUrl: getAppUrl(c.req.url) }), 404);
    }
    const { currentUser } = resolveAuthContext(c, false);
    return c.html(
      renderAdminPage({
        appUrl: getAppUrl(c.req.url),
        stats: getAdminStats(),
        queueStats: getScannerQueueStats(),
        adminQuerySuffix: auth.querySuffix,
        currentUser,
      })
    );
  });

  app.get('/admin/export/:kind', (c) => {
    const auth = isAuthorizedAdmin(c);
    if (!auth.ok) {
      return c.json({ error: 'Not found' }, 404);
    }
    const kind = c.req.param('kind');
    if (kind === 'waitlist') {
      return c.body(exportWaitlistCsv(), 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="tagdrift-waitlist.csv"',
      });
    }
    if (kind === 'users') {
      return c.body(exportUsersCsv(), 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="tagdrift-users.csv"',
      });
    }
    return c.json({ error: 'Unknown export type' }, 400);
  });

  // --- 1-Click Email Unsubscribe / Pause Route ---
  app.get('/monitors/unsubscribe', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    const token = c.req.query('token') ?? '';
    const paused = pauseMonitorByUnsubscribeToken(token);
    if (paused) trackEvent('monitor_unsubscribed', paused.name);
    return c.html(
      renderUnsubscribePage({
        appUrl: getAppUrl(c.req.url),
        monitorName: paused?.name ?? null,
        currentUser,
      })
    );
  });

  // --- Passwordless Email Auth Routes ---
  app.get('/login', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    if (currentUser) {
      return c.redirect('/dashboard');
    }
    const errParam = c.req.query('error');
    const errorMessage =
      errParam === 'invalid_link'
        ? 'That sign-in link has expired or was already used. Request a fresh one below.'
        : undefined;
    return c.html(renderLoginPage({ appUrl: getAppUrl(c.req.url), currentUser, errorMessage }));
  });

  app.post('/api/auth/request', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(authRequestRateMap, clientIp, 8, 10 * 60_000)) {
      return c.json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.' }, 429);
    }
    // Fail loudly in production if email transport isn't configured instead of faking 200 OK
    if (process.env.NODE_ENV === 'production' && !isEmailLive()) {
      return c.json(
        { error: 'Email sign-in is temporarily unavailable while email delivery is being configured.' },
        503
      );
    }

    try {
      const body = await c.req.json();
      const { email } = z.object({ email: z.string().trim().email().max(200) }).parse(body);
      const challenge = createLoginChallenge(email);
      const base = getAppUrl(c.req.url).replace(/\/$/, '');
      const magicUrl = `${base}/auth/verify?token=${encodeURIComponent(challenge.magicToken)}`;
      const sent = await sendLoginVerificationEmail({
        email: challenge.email,
        magicUrl,
        code: challenge.code,
      });
      trackEvent('auth_code_requested', sent.mode);

      const showSandboxPreview = sent.mode === 'sandbox' && process.env.NODE_ENV !== 'production';
      return c.json({
        ok: true,
        mode: sent.mode,
        message:
          sent.mode === 'resend'
            ? `Check your inbox (${challenge.email}) — enter the 6-digit code below or click the sign-in link.`
            : `Sign-in code generated for ${challenge.email}. Enter the 6-digit code below or click the magic link.`,
        ...(showSandboxPreview ? { devPreview: { code: challenge.code, magicUrl } } : {}),
      });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Please enter a valid email address.' }, 400);
    }
  });

  app.get('/auth/verify', (c) => {
    const token = c.req.query('token') ?? '';
    const user = verifyMagicToken(token);
    if (!user) {
      return c.redirect('/login?error=invalid_link');
    }
    establishSessionForUser(c, user);
    trackEvent('auth_login_success', 'magic_link');
    return c.redirect('/dashboard');
  });

  app.post('/api/auth/verify-code', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(authVerifyRateMap, clientIp, 15, 10 * 60_000)) {
      return c.json({ error: 'Too many verification attempts. Please wait a few minutes and request a new code.' }, 429);
    }

    try {
      const body = await c.req.json();
      const parsed = z
        .object({
          email: z.string().trim().email().max(200),
          code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit numeric code'),
        })
        .parse(body);

      const result = verifyLoginCode(parsed.email, parsed.code);
      if (result.lockedOut) {
        return c.json(
          { error: 'Too many failed code attempts. For your security, this code has been invalidated—please request a new one.' },
          429
        );
      }
      if (!result.user) {
        return c.json(
          {
            error:
              result.remainingAttempts > 0
                ? `Invalid 6-digit code (${result.remainingAttempts} attempt${result.remainingAttempts === 1 ? '' : 's'} remaining).`
                : 'Invalid or expired 6-digit code. Please request a fresh code.',
          },
          401
        );
      }
      establishSessionForUser(c, result.user);
      trackEvent('auth_login_success', 'otp_code');
      return c.json({ ok: true, user: result.user });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Verification failed' }, 400);
    }
  });

  app.post('/api/auth/logout', (c) => {
    const sessionToken = getCookie(c, 'td_session');
    deleteSession(sessionToken);
    deleteCookie(c, 'td_session', { path: '/' });
    const accept = c.req.header('accept') ?? '';
    if (accept.includes('application/json')) {
      return c.json({ ok: true });
    }
    return c.redirect('/');
  });

  app.get('/api/auth/me', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    return c.json({ authenticated: Boolean(currentUser), user: currentUser });
  });

  // --- Server-Rendered Web Pages ---
  app.get('/', (c) => {
    const { currentUser, workspaceId } = resolveAuthContext(c);
    const html = renderHomePage({
      appUrl: getAppUrl(c.req.url),
      browserAvailable: Boolean(detectLocalBrowserExecutable()),
      recentAudits: listRecentAudits(6, workspaceId),
      waitlistCount: countWaitlistEmails(),
      currentUser,
    });
    return c.html(html);
  });

  app.get('/privacy', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    return c.html(renderPrivacyPage(getAppUrl(c.req.url), currentUser));
  });

  app.get('/terms', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    return c.html(renderTermsPage(getAppUrl(c.req.url), currentUser));
  });

  app.get('/report/:id', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    const report = getAudit(c.req.param('id'));
    if (!report) {
      return c.html(
        renderNotFoundPage({
          appUrl: getAppUrl(c.req.url),
          title: 'Audit report not found',
          message: 'This audit link may have expired or does not exist. Run a fresh free scan below.',
          currentUser,
        }),
        404
      );
    }
    let baselineDiff: { baselineId: string; changes: ReturnType<typeof detectDrift> } | null = null;
    const baselineId = c.req.query('baseline');
    if (baselineId && baselineId !== report.id) {
      const baseAudit = getAudit(baselineId);
      if (baseAudit && baseAudit.hostname === report.hostname) {
        baselineDiff = { baselineId: baseAudit.id, changes: detectDrift(baseAudit, report) };
      }
    }
    return c.html(renderReportPage(report, getAppUrl(c.req.url), currentUser, baselineDiff));
  });

  app.get('/tools/gcd-decoder', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    const initialInput = c.req.query('input') ?? '';
    return c.html(renderGcdDecoderPage(getAppUrl(c.req.url), initialInput, currentUser));
  });

  app.get('/tools/robots-checker', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    return c.html(renderRobotsCheckerPage(getAppUrl(c.req.url), currentUser));
  });

  app.get('/dashboard', (c) => {
    const { currentUser, workspaceId } = resolveAuthContext(c);
    const html = renderDashboardPage({
      appUrl: getAppUrl(c.req.url),
      plan: getWorkspacePlan(workspaceId),
      monitors: listMonitors(workspaceId),
      driftEvents: listDriftEvents(20, workspaceId),
      stripeLive: isStripeLive(),
      currentUser,
    });
    return c.html(html);
  });

  app.get('/integrations/:slug', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    const slug = c.req.param('slug');
    const data = INTEGRATION_PAGES.find((p) => p.slug === slug);
    if (!data) {
      return c.html(
        renderNotFoundPage({
          appUrl: getAppUrl(c.req.url),
          title: 'Integration guide not found',
          message: 'We could not find that integration page. Explore Shopify, GTM, Next.js, Slack, or n8n from the footer.',
          currentUser,
        }),
        404
      );
    }
    return c.html(renderIntegrationPage(data, getAppUrl(c.req.url), currentUser));
  });

  app.get('/compare/:slug', (c) => {
    const { currentUser } = resolveAuthContext(c, false);
    const slug = c.req.param('slug');
    const data = COMPARE_PAGES.find((p) => p.slug === slug);
    if (!data) {
      return c.html(
        renderNotFoundPage({
          appUrl: getAppUrl(c.req.url),
          title: 'Comparison page not found',
          message: 'We could not find that comparison guide. Try ObservePoint, Tag Inspector, Hexowatch, or Visualping.',
          currentUser,
        }),
        404
      );
    }
    return c.html(renderComparePage(data, getAppUrl(c.req.url), currentUser));
  });

  // --- Public & Private Workspace REST APIs ---
  app.post('/api/audit', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(auditRateMap, clientIp, 12, 60_000)) {
      return c.json({ error: 'Rate limit exceeded. Please wait a minute before scanning again.' }, 429);
    }

    try {
      const { workspaceId } = resolveAuthContext(c);
      const body = await c.req.json();
      const parsed = auditRequestSchema.parse(body);
      const validated = await validatePublicUrl(parsed.url);
      if (process.env.DISABLE_DOMAIN_COOLDOWN !== 'true') {
        const waitSec = checkDomainCooldown(validated.hostname, 20_000);
        if (waitSec > 0) {
          const recentAuditId = getLatestAuditIdForHost(validated.hostname);
          return c.json(
            {
              error: `To protect site servers from rapid re-scans, please wait ${waitSec}s before scanning ${validated.hostname} again.`,
              recentAuditId,
            },
            429
          );
        }
      }
      const report = await runSiteAudit(validated.toString(), parsed.mode);
      saveAudit(report, workspaceId);
      trackEvent(`audit_${report.scanMode}`, report.hostname);
      return c.json({ report });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to audit URL';
      const status = message.includes('queue') ? 503 : 400;
      return c.json({ error: message }, status);
    }
  });

  app.get('/api/audits/:id', (c) => {
    const report = getAudit(c.req.param('id'));
    if (!report) return c.json({ error: 'Audit not found' }, 404);
    return c.json({ report });
  });

  app.get('/api/tools/gcd-decode', (c) => {
    const input = c.req.query('input') ?? '';
    const extracted = extractConsentParamsFromInput(input);
    const decoded = decodeConsentMode(extracted);
    if (input.trim()) trackEvent('tool_gcd_decode', decoded.verdict);
    return c.json(decoded);
  });

  app.get('/api/tools/robots-check', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(robotsRateMap, clientIp, 15, 60_000)) {
      return c.json({ error: 'Rate limit exceeded. Please wait a minute before checking again.' }, 429);
    }
    const rawUrl = c.req.query('url') ?? '';
    try {
      const { response: res, finalUrl: resolvedFinal } = await safeFetch(rawUrl, {
        timeoutMs: 9000,
        maxRedirects: 5,
        headers: { 'User-Agent': 'TagDriftBot/1.0 (+https://tagdrift.dev)' },
      });
      const html = await readTextLimited(res, 1024 * 1024);
      const xRobotsTag = res.headers.get('x-robots-tag');
      const { metaRobots } = extractSeoFromHtml(html);
      const finalUrl = new URL(resolvedFinal);
      const result = await fetchAndCheckRobots(finalUrl, metaRobots, xRobotsTag);
      trackEvent('tool_robots_check', finalUrl.hostname);
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Robots check failed' }, 400);
    }
  });

  app.get('/api/monitors', (c) => {
    const { workspaceId } = resolveAuthContext(c);
    return c.json({
      plan: getWorkspacePlan(workspaceId),
      monitors: listMonitors(workspaceId),
    });
  });

  app.post('/api/monitors', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(monitorRateMap, clientIp, 25, 60_000)) {
      return c.json({ error: 'Too many monitor requests. Please slow down.' }, 429);
    }

    try {
      const { workspaceId, currentUser } = resolveAuthContext(c);
      const plan = getWorkspacePlan(workspaceId);
      const existing = listMonitors(workspaceId);
      if (existing.length >= plan.maxMonitors) {
        return c.json(
          {
            error: currentUser
              ? `Free plan limit reached (${existing.length}/${plan.maxMonitors} monitors). Delete an unused monitor to add another.`
              : `Guest workspace limit reached (${existing.length}/${plan.maxMonitors} monitors). Sign in free with email to unlock 5 synced monitors.`,
          },
          403
        );
      }

      const body = await c.req.json();
      const parsed = createMonitorSchema.parse(body);
      const validatedUrl = await validatePublicUrl(parsed.url);
      if (parsed.webhookUrl) {
        try {
          await validatePublicUrl(parsed.webhookUrl);
        } catch {
          return c.json(
            { error: 'Webhook URL must be a valid public HTTPS/HTTP endpoint (local or private network addresses are blocked).' },
            400
          );
        }
      }

      const cleanedEmail =
        parsed.emailTarget && parsed.emailTarget.trim() ? parsed.emailTarget.trim().toLowerCase() : null;

      // Production anti-spam guardrail: prevent anonymous spam relay to arbitrary third-party emails
      if (process.env.NODE_ENV === 'production' && cleanedEmail) {
        if (!currentUser) {
          return c.json(
            { error: 'Please sign in free with email first to enable email drift alerts (prevents email spam).' },
            403
          );
        }
        if (cleanedEmail !== currentUser.email.toLowerCase()) {
          return c.json(
            { error: `Free email alerts can only be sent to your verified account email (${currentUser.email}).` },
            403
          );
        }
      }

      const cleanName = parsed.name.trim() || validatedUrl.hostname.replace(/^www\./, '');

      // Prevent baselineAuditId IDOR across unrelated domains
      let baselineAudit = parsed.baselineAuditId ? getAudit(parsed.baselineAuditId) : null;
      if (baselineAudit && baselineAudit.hostname.toLowerCase() !== validatedUrl.hostname.toLowerCase()) {
        baselineAudit = null;
      }

      // Guests limited to daily minimum interval in production to protect 1GB server CPU
      const effectiveInterval =
        process.env.NODE_ENV === 'production' && !currentUser
          ? Math.max(1440, parsed.intervalMinutes)
          : parsed.intervalMinutes;

      const monitor = createMonitor({
        workspaceId,
        name: cleanName,
        url: validatedUrl.toString(),
        intervalMinutes: effectiveInterval,
        webhookUrl: parsed.webhookUrl ? parsed.webhookUrl.trim() : null,
        webhookType: parsed.webhookType,
        emailTarget: cleanedEmail,
        scanMode: parsed.scanMode,
        baselineAuditId: baselineAudit?.id ?? null,
        lastScore: baselineAudit?.score ?? null,
      });

      if (parsed.runInitialCheck && !baselineAudit) {
        const result = await runMonitorCheckNow(monitor.id, getAppUrl(c.req.url), workspaceId);
        baselineAudit = result.audit;
      }

      trackEvent('monitor_created', validatedUrl.hostname);
      return c.json({ monitor: listMonitors(workspaceId).find((m) => m.id === monitor.id) ?? monitor, baselineAudit }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Could not create monitor' }, 400);
    }
  });

  app.patch('/api/monitors/:id', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(monitorRateMap, clientIp, 25, 60_000)) {
      return c.json({ error: 'Too many requests. Please slow down.' }, 429);
    }

    try {
      const { workspaceId, currentUser } = resolveAuthContext(c);
      const body = await c.req.json();
      const parsed = updateMonitorSchema.parse(body);
      let cleanedWebhook: string | null | undefined = undefined;
      if (parsed.webhookUrl !== undefined) {
        if (parsed.webhookUrl && parsed.webhookUrl.trim()) {
          try {
            cleanedWebhook = (await validatePublicUrl(parsed.webhookUrl.trim())).toString();
          } catch {
            return c.json(
              { error: 'Webhook URL must be a valid public HTTPS/HTTP endpoint (local or private network addresses are blocked).' },
              400
            );
          }
        } else {
          cleanedWebhook = null;
        }
      }
      const cleanedEmail =
        parsed.emailTarget === undefined
          ? undefined
          : parsed.emailTarget && parsed.emailTarget.trim()
            ? parsed.emailTarget.trim().toLowerCase()
            : null;

      if (process.env.NODE_ENV === 'production' && cleanedEmail) {
        if (!currentUser || cleanedEmail !== currentUser.email.toLowerCase()) {
          return c.json(
            { error: 'Free email alerts require signing in and must match your verified email address.' },
            403
          );
        }
      }

      const updated = updateMonitorSettings(c.req.param('id'), workspaceId, {
        name: parsed.name?.trim(),
        webhookUrl: cleanedWebhook,
        webhookType: parsed.webhookType,
        emailTarget: cleanedEmail,
        intervalMinutes: parsed.intervalMinutes,
        active: parsed.active,
      });
      if (!updated) return c.json({ error: 'Monitor not found' }, 404);
      return c.json({ monitor: updated });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Could not update monitor' }, 400);
    }
  });

  app.post('/api/monitors/:id/baseline', (c) => {
    const { workspaceId } = resolveAuthContext(c);
    const updated = setMonitorBaseline(c.req.param('id'), workspaceId);
    if (!updated) {
      return c.json({ error: 'Monitor or latest audit not found' }, 404);
    }
    trackEvent('monitor_baseline_accepted', updated.name);
    return c.json({ monitor: updated });
  });

  app.post('/api/monitors/:id/check', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(monitorRateMap, clientIp, 15, 60_000)) {
      return c.json({ error: 'Too many manual checks. Please wait a minute.' }, 429);
    }
    try {
      const { workspaceId } = resolveAuthContext(c);
      const result = await runMonitorCheckNow(c.req.param('id'), getAppUrl(c.req.url), workspaceId);
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Monitor check failed' }, 400);
    }
  });

  app.post('/api/monitors/:id/simulate-drift', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(simulateRateMap, clientIp, 5, 60_000)) {
      return c.json({ error: 'Simulation rate limit reached. Please wait a minute.' }, 429);
    }
    try {
      const { workspaceId } = resolveAuthContext(c);
      const result = await runSimulatedDriftTest(c.req.param('id'), getAppUrl(c.req.url), workspaceId);
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Drift simulation failed' }, 400);
    }
  });

  app.delete('/api/monitors/:id', (c) => {
    const { workspaceId } = resolveAuthContext(c);
    const deleted = deleteMonitor(c.req.param('id'), workspaceId);
    if (!deleted) return c.json({ error: 'Monitor not found' }, 404);
    return c.json({ deleted: true });
  });

  app.get('/api/drift', (c) => {
    const { workspaceId } = resolveAuthContext(c);
    return c.json({ events: listDriftEvents(30, workspaceId) });
  });

  app.post('/api/waitlist', async (c) => {
    const clientIp = getClientIp(c);
    if (!checkSlidingLimit(waitlistRateMap, clientIp, 10, 10 * 60_000)) {
      return c.json({ error: 'Too many requests. Please try again later.' }, 429);
    }
    try {
      const body = await c.req.json();
      const parsed = z
        .object({
          email: z.string().email().max(200),
          source: z.string().max(40).optional().default('landing'),
        })
        .parse(body);
      const result = saveWaitlistEmail(parsed.email, parsed.source);
      trackEvent('waitlist_signup', parsed.source);
      return c.json(result, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Please enter a valid email address.' }, 400);
    }
  });

  // --- Billing Endpoints (Hard-locked in production when live billing is off) ---
  app.post('/api/billing/checkout', async (c) => {
    try {
      const { workspaceId } = resolveAuthContext(c);
      const body = await c.req.json();
      const plan = body?.plan === 'agency' ? 'agency' : 'solo';
      const result = await createCheckoutForPlan(plan, getAppUrl(c.req.url), workspaceId);
      return c.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Checkout error';
      return c.json({ error: msg }, msg.includes('waitlist') ? 503 : 400);
    }
  });

  app.post('/api/billing/webhook', async (c) => {
    try {
      const rawBody = await c.req.text();
      const sig = c.req.header('stripe-signature');
      const result = handleStripeWebhookEvent(rawBody, sig);
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'Webhook verification failed' }, 400);
    }
  });

  // Branded 404 fallback for all unknown web & API routes
  app.notFound((c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: 'API endpoint not found' }, 404);
    }
    const { currentUser } = resolveAuthContext(c, false);
    return c.html(renderNotFoundPage({ appUrl: getAppUrl(c.req.url), currentUser }), 404);
  });

  return app;
}
