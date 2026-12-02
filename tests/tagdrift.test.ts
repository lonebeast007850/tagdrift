import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../dist/app.js';
import { closeDb, getDb, saveAudit } from '../dist/db/database.js';
import { decodeConsentMode, extractConsentParamsFromInput } from '../dist/engine/consentDecoder.js';
import { createSimulatedDriftReport, detectDrift } from '../dist/engine/driftDetector.js';
import { parseRobotsTxt } from '../dist/engine/robotsChecker.js';
import { extractSeoFromHtml, TagCollector } from '../dist/engine/tagParser.js';
import { isPrivateIp, validatePublicUrl } from '../dist/engine/urlGuard.js';
import type { AuditReport } from '../src/types.js';

function makeBaselineAudit(): AuditReport {
  return {
    id: 'base12345678',
    url: 'https://example-store.com/',
    finalUrl: 'https://example-store.com/',
    hostname: 'example-store.com',
    scannedAt: new Date().toISOString(),
    scanMode: 'browser',
    durationMs: 1200,
    httpStatus: 200,
    ttfbMs: 140,
    httpsEnabled: true,
    securityHeaders: { hsts: true, csp: false, xFrameOptions: true, xContentTypeOptions: true },
    score: 96,
    grade: 'A',
    summary: { critical: 0, warning: 0, info: 1, pass: 4 },
    tags: [
      { vendor: 'Google Analytics 4', category: 'analytics', ids: ['G-ABCD123456'], detectedVia: ['network'], events: ['page_view'] },
      { vendor: 'Google Tag Manager', category: 'tag-manager', ids: ['GTM-XYZ999'], detectedVia: ['html'], events: [] },
    ],
    cmpDetected: ['Cookiebot'],
    consentMode: {
      gcsValues: ['G111'],
      gcdValues: ['13r3r3r3r5'],
      decoded: decodeConsentMode({ gcd: '13r3r3r3r5', gcs: 'G111' }),
      preConsentAdBeacons: [],
      postAcceptGcs: 'G111',
      postAcceptGcd: '13r3r3r3r5',
      acceptButtonClicked: true,
    },
    robots: parseRobotsTxt('User-agent: *\nAllow: /\nSitemap: https://example-store.com/sitemap.xml', 'https://example-store.com/robots.txt', 200, 'index, follow', null),
    seo: {
      title: 'Example Store — Widgets',
      titleLength: 23,
      metaDescription: 'Buy high-quality widgets.',
      canonical: 'https://example-store.com/',
      h1Count: 1,
      ogTitle: 'Example Store',
      ogDescription: 'Widgets',
      ogImage: 'https://example-store.com/og.png',
      ogImageStatus: 200,
      twitterCard: 'summary_large_image',
      structuredDataTypes: ['Organization'],
    },
    runtime: { consoleErrors: [], pageErrors: [], failedRequests: [], totalRequests: 14 },
    issues: [],
  };
}

test('Consent Mode v2 decoder parses gcd, gcs, and full GA4 collect URLs accurately', () => {
  const healthy = decodeConsentMode({ gcd: '13r3r3r3r5', gcs: 'G111' });
  assert.equal(healthy.isValid, true);
  assert.equal(healthy.verdict, 'healthy_granted');
  assert.equal(healthy.ad_storage.defaultState, 'denied');
  assert.equal(healthy.ad_storage.updateState, 'granted');
  assert.equal(healthy.ad_personalization.effectiveState, 'granted');

  const unconfigured = decodeConsentMode({ gcd: '13l3l3l3l1' });
  assert.equal(unconfigured.verdict, 'unconfigured');
  assert.equal(unconfigured.ad_storage.code, 'l');

  const extendedShopify = decodeConsentMode({ gcd: '13l3l3l3l5l1', gcs: 'G1--' });
  assert.equal(extendedShopify.isValid, true);
  assert.equal(extendedShopify.verdict, 'unconfigured');
  assert.equal(extendedShopify.ad_storage.code, 'l');

  const gcsUnset = decodeConsentMode({ gcs: 'G1--' });
  assert.equal(gcsUnset.isValid, true);
  assert.equal(gcsUnset.verdict, 'unconfigured');

  const partial = decodeConsentMode({ gcd: '13r3r3l3l5' });
  assert.equal(partial.isValid, true);
  assert.ok(partial.warnings.some((w) => w.includes('ad_user_data')));

  const extracted = extractConsentParamsFromInput(
    'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST12345&gcs=G100&gcd=13p3p3p3p5&en=page_view'
  );
  assert.equal(extracted.gcs, 'G100');
  assert.equal(extracted.gcd, '13p3p3p3p5');
  const fromUrl = decodeConsentMode(extracted);
  assert.equal(fromUrl.verdict, 'healthy_denied_pre_consent');
  assert.ok(fromUrl.warnings.some((w) => w.includes('G100')));
});

test('robots.txt parser detects Disallow: /, Googlebot overrides, and noindex', () => {
  const blocked = parseRobotsTxt('User-agent: *\nDisallow: /\n', 'https://a.com/robots.txt', 200, null, null);
  assert.equal(blocked.blocksAllCrawlers, true);
  assert.equal(blocked.blocksGooglebot, true);

  const googleAllowed = parseRobotsTxt(
    'User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n',
    'https://a.com/robots.txt',
    200,
    'index, follow',
    null
  );
  assert.equal(googleAllowed.blocksAllCrawlers, true);
  assert.equal(googleAllowed.blocksGooglebot, false);

  const noindexHeader = parseRobotsTxt('User-agent: *\nAllow: /', 'https://a.com/robots.txt', 200, null, 'noindex, nofollow');
  assert.equal(noindexHeader.isNoindex, true);
  assert.equal(noindexHeader.isNofollow, true);
});

test('SSRF URL guard blocks localhost, cloud metadata, private IPs, and non-HTTP schemes', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('192.168.1.10'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);

  await assert.rejects(() => validatePublicUrl('http://127.0.0.1:3456'));
  await assert.rejects(() => validatePublicUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() => validatePublicUrl('http://localhost:8080'));
  await assert.rejects(() => validatePublicUrl('file:///etc/passwd'));
});

test('TagCollector extracts HTML tags, CMPs, and pre-consent network ad beacons', () => {
  const collector = new TagCollector();
  collector.inspectHtml(`
    <html><head>
      <title>Demo Shop</title>
      <script src="https://consent.cookiebot.com/uc.js"></script>
      <script src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234"></script>
      <script>fbq('init', '123456789012345');</script>
    </head><body><h1>Hello</h1></body></html>
  `);
  collector.inspectNetworkUrl('https://www.facebook.com/tr?id=123456789012345&ev=PageView', false);
  collector.inspectNetworkUrl(
    'https://www.google-analytics.com/g/collect?tid=G-SHOP99999&en=page_view&gcs=G100&gcd=13p3p3p3p5',
    false
  );

  const tags = collector.toArray();
  assert.ok(tags.some((t) => t.vendor === 'Google Tag Manager' && t.ids.includes('GTM-ABC1234')));
  assert.ok(tags.some((t) => t.vendor === 'Google Analytics 4' && t.ids.includes('G-SHOP99999')));
  assert.ok(tags.some((t) => t.vendor === 'Meta Pixel' && t.firedBeforeConsent === true));
  assert.ok(collector.cmpDetected.has('Cookiebot'));
  assert.equal(collector.preConsentAdBeacons.size, 1);

  const { seo } = extractSeoFromHtml('<title>Test &amp; Co</title><meta name="description" content="Desc"><h1>Hi</h1>');
  assert.equal(seo.title, 'Test & Co');
  assert.equal(seo.h1Count, 1);
});

test('DriftDetector flags noindex leaks, dropped GA4 tags, Consent Mode regressions, and simulated drift', () => {
  const baseline = makeBaselineAudit();
  const simulated = createSimulatedDriftReport(baseline);
  const changes = detectDrift(baseline, simulated);

  assert.ok(changes.some((c) => c.id === 'drift-noindex-leak' && c.severity === 'critical'));
  assert.ok(changes.some((c) => c.category === 'tracking' && c.severity === 'critical'));
  assert.ok(changes.some((c) => c.id === 'drift-score-drop'));
});

test('Hono SSR pages, SEO files, and SQLite API endpoints work end-to-end', async () => {
  process.env.DATABASE_PATH = ':memory:';
  getDb(':memory:');
  const app = createApp('http://localhost:3456');

  const homeRes = await app.request('/');
  assert.equal(homeRes.status, 200);
  const homeHtml = await homeRes.text();
  assert.ok(homeHtml.includes('TagDrift'));
  assert.ok(homeHtml.includes('100% Free Open Access'));
  assert.ok(homeHtml.includes('Catch tracking &amp; SEO drift before revenue drops.'));

  const waitlistRes = await app.request('/api/waitlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'founder@example.com', source: 'landing' }),
  });
  assert.equal(waitlistRes.status, 201);
  const waitlistJson = (await waitlistRes.json()) as { saved: boolean; total: number };
  assert.equal(waitlistJson.saved, true);
  assert.ok(waitlistJson.total >= 1);

  const sitemapRes = await app.request('/sitemap.xml');
  assert.equal(sitemapRes.status, 200);
  const sitemapXml = await sitemapRes.text();
  assert.ok(sitemapXml.includes('/integrations/shopify'));
  assert.ok(sitemapXml.includes('/compare/observepoint'));
  assert.ok(!sitemapXml.includes('/dashboard'), 'Dashboard must be excluded from sitemap');

  // Verify security headers & OG image
  assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(homeRes.headers.get('x-frame-options'), 'DENY');
  assert.ok((homeRes.headers.get('content-security-policy') ?? '').includes("frame-ancestors 'none'"));

  const ogRes = await app.request('/og-image.svg');
  assert.equal(ogRes.status, 200);
  assert.ok((ogRes.headers.get('content-type') ?? '').includes('image/svg+xml'));

  // Verify CSRF cross-origin protection on mutating API calls
  const csrfRes = await app.request('/api/waitlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil-attacker.com' },
    body: JSON.stringify({ email: 'csrf@example.com' }),
  });
  assert.equal(csrfRes.status, 403);

  const llmsRes = await app.request('/llms.txt');
  assert.equal(llmsRes.status, 200);
  assert.ok((await llmsRes.text()).includes('Google Consent Mode v2'));

  const gcdRes = await app.request('/api/tools/gcd-decode?input=13r3r3r3r5');
  assert.equal(gcdRes.status, 200);
  const gcdJson = (await gcdRes.json()) as { verdict: string };
  assert.equal(gcdJson.verdict, 'healthy_granted');

  const faviconRes = await app.request('/favicon.ico');
  assert.equal(faviconRes.status, 200);
  assert.ok((faviconRes.headers.get('content-type') ?? '').includes('image/svg+xml'));

  const notFoundRes = await app.request('/totally-missing-page');
  assert.equal(notFoundRes.status, 404);
  const notFoundHtml = await notFoundRes.text();
  assert.ok(notFoundHtml.includes('Page not found'));
  assert.ok(notFoundHtml.includes('Run a Free Site Audit'));

  const privacyRes = await app.request('/privacy');
  assert.equal(privacyRes.status, 200);
  assert.ok((await privacyRes.text()).includes('Privacy Policy'));

  const termsRes = await app.request('/terms');
  assert.equal(termsRes.status, 200);
  assert.ok((await termsRes.text()).includes('Not Legal, Privacy, or GDPR Compliance Advice'));

  // Save a baseline audit under User A -> User B homepage must NOT display User A's scanned site
  const baseline = makeBaselineAudit();
  const wsCookieA = 'td_ws=ws_aaaaaaaaaaaaaaaaaaaaaaaa';
  const wsCookieB = 'td_ws=ws_bbbbbbbbbbbbbbbbbbbbbbbb';
  saveAudit(baseline, 'ws_aaaaaaaaaaaaaaaaaaaaaaaa');

  const homeARes = await app.request('/', { headers: { Cookie: wsCookieA } });
  assert.ok((await homeARes.text()).includes('example-store.com'));
  const homeBRes = await app.request('/', { headers: { Cookie: wsCookieB } });
  assert.ok(!(await homeBRes.text()).includes('example-store.com'));

  // Unlisted report page must include noindex so search engines never index scanned sites
  const reportRes = await app.request(`/report/${baseline.id}`);
  assert.equal(reportRes.status, 200);
  const reportHtml = await reportRes.text();
  assert.ok(reportHtml.includes('G-ABCD123456'));
  assert.ok(reportHtml.includes('content="noindex, nofollow"'));

  process.env.ALLOW_PRIVATE_URLS = 'true';

  // Monitor name omitted -> defaults cleanly to hostname
  const createMonRes = await app.request('/api/monitors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: wsCookieA },
    body: JSON.stringify({
      url: 'https://example-store.com/',
      intervalMinutes: 1440,
      baselineAuditId: baseline.id,
    }),
  });
  assert.equal(createMonRes.status, 201);
  const monBody = (await createMonRes.json()) as { monitor: { id: string; name: string; active: boolean } };
  assert.equal(monBody.monitor.name, 'example-store.com');
  assert.equal(monBody.monitor.active, true);

  // Verify strict workspace isolation: User B cannot see or edit User A's monitor
  const listBRes = await app.request('/api/monitors', { headers: { Cookie: wsCookieB } });
  const listBJson = (await listBRes.json()) as { monitors: unknown[] };
  assert.equal(listBJson.monitors.length, 0);

  const crossPatchRes = await app.request(`/api/monitors/${monBody.monitor.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: wsCookieB },
    body: JSON.stringify({ active: false }),
  });
  assert.equal(crossPatchRes.status, 404);

  // User A can edit email alert, webhook & pause monitor
  const patchARes = await app.request(`/api/monitors/${monBody.monitor.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: wsCookieA },
    body: JSON.stringify({
      active: false,
      emailTarget: 'alerts@example-store.com',
      webhookUrl: 'https://hooks.slack.com/services/T00/B00/XXX',
      webhookType: 'slack',
    }),
  });
  assert.equal(patchARes.status, 200);
  const patchAJson = (await patchARes.json()) as {
    monitor: { active: boolean; webhookType: string; emailTarget: string };
  };
  assert.equal(patchAJson.monitor.active, false);
  assert.equal(patchAJson.monitor.webhookType, 'slack');
  assert.equal(patchAJson.monitor.emailTarget, 'alerts@example-store.com');

  // Invalid email gets rejected cleanly
  const badEmailRes = await app.request(`/api/monitors/${monBody.monitor.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: wsCookieA },
    body: JSON.stringify({ emailTarget: 'not-an-email' }),
  });
  assert.equal(badEmailRes.status, 400);

  const simRes = await app.request(`/api/monitors/${monBody.monitor.id}/simulate-drift`, {
    method: 'POST',
    headers: { Cookie: wsCookieA },
  });
  assert.equal(simRes.status, 200);
  const simBody = (await simRes.json()) as {
    driftEvent: { changes: unknown[]; webhookResponse: string | null };
  };
  assert.ok(simBody.driftEvent.changes.length >= 2);
  assert.ok(simBody.driftEvent.webhookResponse?.includes('alerts@example-store.com'));

  const dashRes = await app.request('/dashboard', { headers: { Cookie: wsCookieA } });
  assert.equal(dashRes.status, 200);
  const dashHtml = await dashRes.text();
  assert.ok(dashHtml.includes('example-store.com'));
  assert.ok(dashHtml.includes('EMAIL: alerts@example-store.com'));
  assert.ok(dashHtml.includes('PAUSED'));

  const billingRes = await app.request('/api/billing/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: wsCookieA },
    body: JSON.stringify({ plan: 'agency' }),
  });
  assert.equal(billingRes.status, 200);
  const billingJson = (await billingRes.json()) as { plan: string; maxMonitors: number };
  assert.equal(billingJson.plan, 'agency');
  assert.equal(billingJson.maxMonitors, 50);

  delete process.env.ALLOW_PRIVATE_URLS;
  closeDb();
});

test('Passwordless Email Auth (6-digit code, single-use, workspace merge, session & logout)', async () => {
  process.env.DATABASE_PATH = ':memory:';
  process.env.ALLOW_PRIVATE_URLS = 'true';
  getDb(':memory:');
  const app = createApp('http://localhost:3456');

  // 1. Guest creates a monitor before signing in
  const guestCookie = 'td_ws=ws_111111111111111111111111';
  const guestMonRes = await app.request('/api/monitors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
    body: JSON.stringify({ url: 'https://guest-shop.com/', intervalMinutes: 1440 }),
  });
  assert.equal(guestMonRes.status, 201);

  // 2. Request passwordless email login code
  const reqRes = await app.request('/api/auth/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@guest-shop.com' }),
  });
  assert.equal(reqRes.status, 200);
  const reqJson = (await reqRes.json()) as { ok: boolean; devPreview?: { code: string; magicUrl: string } };
  assert.equal(reqJson.ok, true);
  assert.ok(reqJson.devPreview?.code && /^\d{6}$/.test(reqJson.devPreview.code));

  // 3. Wrong code rejected
  const badCodeRes = await app.request('/api/auth/verify-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@guest-shop.com', code: '000000' }),
  });
  assert.equal(badCodeRes.status, 401);

  // 4. Correct 6-digit code verifies, sets td_session cookie, and merges guest workspace monitor!
  const verifyRes = await app.request('/api/auth/verify-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: guestCookie },
    body: JSON.stringify({ email: 'owner@guest-shop.com', code: reqJson.devPreview.code }),
  });
  assert.equal(verifyRes.status, 200);
  const setCookieHeader = verifyRes.headers.get('set-cookie') ?? '';
  const sessionMatch = setCookieHeader.match(/td_session=([a-f0-9]{48})/);
  assert.ok(sessionMatch, 'td_session cookie issued');
  const sessionCookie = `td_session=${sessionMatch[1]}`;

  // 5. Reusing same code fails (single-use)
  const reuseRes = await app.request('/api/auth/verify-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@guest-shop.com', code: reqJson.devPreview.code }),
  });
  assert.equal(reuseRes.status, 401);

  // 6. Signed-in user sees merged monitor even from a brand-new browser without guestCookie!
  const meRes = await app.request('/api/auth/me', { headers: { Cookie: sessionCookie } });
  const meJson = (await meRes.json()) as { authenticated: boolean; user: { email: string } };
  assert.equal(meJson.authenticated, true);
  assert.equal(meJson.user.email, 'owner@guest-shop.com');

  const monListRes = await app.request('/api/monitors', { headers: { Cookie: sessionCookie } });
  const monListJson = (await monListRes.json()) as { monitors: Array<{ name: string }> };
  assert.equal(monListJson.monitors.length, 1);
  assert.equal(monListJson.monitors[0].name, 'guest-shop.com');

  // 7. Dashboard renders signed-in state & pre-fills email
  const dashRes = await app.request('/dashboard', { headers: { Cookie: sessionCookie } });
  const dashHtml = await dashRes.text();
  assert.ok(dashHtml.includes('owner@guest-shop.com'));
  assert.ok(dashHtml.includes('Sign out'));

  // 8. Logout invalidates session
  const logoutRes = await app.request('/api/auth/logout', {
    method: 'POST',
    headers: { Cookie: sessionCookie, Accept: 'application/json' },
  });
  assert.equal(logoutRes.status, 200);

  const afterLogoutMe = await app.request('/api/auth/me', { headers: { Cookie: sessionCookie } });
  const afterLogoutJson = (await afterLogoutMe.json()) as { authenticated: boolean };
  assert.equal(afterLogoutJson.authenticated, false);

  delete process.env.ALLOW_PRIVATE_URLS;
  closeDb();
});

test('Principal AppSec & BA Hardening (OTP 5-attempt lockout, x-api-key, baseline reset, unsubscribe, prod locks & /admin)', async () => {
  process.env.DATABASE_PATH = ':memory:';
  process.env.ALLOW_PRIVATE_URLS = 'true';
  process.env.ADMIN_SECRET = 'super_secret_founder_key_2026';
  process.env.TAGDRIFT_API_KEY = 'td_demo_local_key';
  getDb(':memory:');
  const app = createApp('http://localhost:3456');

  // 1. OTP 5-attempt brute-force lockout burns token after 5 wrong guesses
  const reqRes = await app.request('/api/auth/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'lockout@example.com' }),
  });
  const reqJson = (await reqRes.json()) as { devPreview: { code: string } };
  const validCode = reqJson.devPreview.code;
  const wrongCode = validCode === '111111' ? '222222' : '111111';

  for (let i = 0; i < 4; i++) {
    const failRes = await app.request('/api/auth/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lockout@example.com', code: wrongCode }),
    });
    assert.equal(failRes.status, 401);
  }
  const fifthRes = await app.request('/api/auth/verify-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'lockout@example.com', code: wrongCode }),
  });
  assert.equal(fifthRes.status, 429);

  // Even the real code must now fail because token was burned on 5th failed attempt!
  const burnedRes = await app.request('/api/auth/verify-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'lockout@example.com', code: validCode }),
  });
  assert.equal(burnedRes.status, 401);

  // 2. Real x-api-key CI/CD authentication works without browser cookies
  const baseline = makeBaselineAudit();
  saveAudit(baseline, 'default');
  const monRes = await app.request('/api/monitors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': 'td_demo_local_key' },
    body: JSON.stringify({
      url: 'https://example-store.com/',
      intervalMinutes: 1440,
      baselineAuditId: baseline.id,
      emailTarget: 'ops@example-store.com',
    }),
  });
  assert.equal(monRes.status, 201);
  const monJson = (await monRes.json()) as { monitor: { id: string; unsubscribeToken: string } };

  const apiKeyList = await app.request('/api/monitors', { headers: { 'x-api-key': 'td_demo_local_key' } });
  const apiKeyListJson = (await apiKeyList.json()) as { monitors: Array<{ id: string }> };
  assert.equal(apiKeyListJson.monitors.length, 1);
  assert.equal(apiKeyListJson.monitors[0].id, monJson.monitor.id);

  // 3. Simulate drift -> /report/:id?baseline=... shows Live Drift Diff Banner -> Accept Baseline resets!
  const simRes = await app.request(`/api/monitors/${monJson.monitor.id}/simulate-drift`, {
    method: 'POST',
    headers: { 'x-api-key': 'td_demo_local_key' },
  });
  assert.equal(simRes.status, 200);
  const simJson = (await simRes.json()) as { audit: { id: string } };

  const diffReportRes = await app.request(`/report/${simJson.audit.id}?baseline=${baseline.id}`);
  assert.equal(diffReportRes.status, 200);
  assert.ok((await diffReportRes.text()).includes('LIVE DRIFT DIFF VS BASELINE'));

  const baseResetRes = await app.request(`/api/monitors/${monJson.monitor.id}/baseline`, {
    method: 'POST',
    headers: { 'x-api-key': 'td_demo_local_key' },
  });
  assert.equal(baseResetRes.status, 200);

  // 4. 1-Click Email Unsubscribe pauses monitor and clears emailTarget
  const unsubRes = await app.request(`/monitors/unsubscribe?token=${monJson.monitor.unsubscribeToken}`);
  assert.equal(unsubRes.status, 200);
  assert.ok((await unsubRes.text()).includes('ALERTS PAUSED'));

  // 5. Production mode locks down sandbox billing (503) and unconfigured auth email (503)
  process.env.NODE_ENV = 'production';
  const prodBillingRes = await app.request('/api/billing/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': 'td_demo_local_key' },
    body: JSON.stringify({ plan: 'agency' }),
  });
  assert.equal(prodBillingRes.status, 503);

  const prodAuthRes = await app.request('/api/auth/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'prod@example.com' }),
  });
  assert.equal(prodAuthRes.status, 503);
  process.env.NODE_ENV = 'development';

  // 6. Founder /admin cockpit & CSV export gated strictly by ADMIN_SECRET
  const unauthAdmin = await app.request('/admin');
  assert.equal(unauthAdmin.status, 404);

  const authAdmin = await app.request('/admin?secret=super_secret_founder_key_2026');
  assert.equal(authAdmin.status, 200);
  assert.ok((await authAdmin.text()).includes('TagDrift Admin Analytics'));

  const csvRes = await app.request('/admin/export/waitlist?secret=super_secret_founder_key_2026');
  assert.equal(csvRes.status, 200);
  assert.ok((await csvRes.text()).startsWith('email,source,created_at'));

  // 7. DOM XSS escaping verified in /tools/robots-checker
  const robotsPageHtml = await (await app.request('/tools/robots-checker')).text();
  assert.ok(robotsPageHtml.includes('tdEsc(data.metaRobots'));
  assert.ok(robotsPageHtml.includes('tdEsc(data.xRobotsTag'));

  delete process.env.ADMIN_SECRET;
  delete process.env.ALLOW_PRIVATE_URLS;
  closeDb();
});
