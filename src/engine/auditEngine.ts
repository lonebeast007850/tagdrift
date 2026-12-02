import crypto from 'node:crypto';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import type { AuditIssue, AuditReport, RuntimeDiagnostics, ScanMode } from '../types.js';
import { decodeConsentMode } from './consentDecoder.js';
import { fetchAndCheckRobots } from './robotsChecker.js';
import { extractSeoFromHtml, TagCollector } from './tagParser.js';
import { readTextLimited, safeFetch, validatePublicUrl } from './urlGuard.js';

const BROWSER_CANDIDATES = [
  process.env.CHROMIUM_EXECUTABLE_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter((p): p is string => Boolean(p));

/**
 * Concurrency semaphore preventing multiple simultaneous Chromium launches from
 * exhausting memory (OOM) on 1GB Fly.io / Render containers.
 */
class BrowserSemaphore {
  private active = 0;
  private queue: Array<{ resolve: () => void; reject: (err: Error) => void; timer: NodeJS.Timeout }> = [];

  private get maxConcurrent(): number {
    return Math.max(1, Number(process.env.MAX_CONCURRENT_BROWSERS ?? 1));
  }

  private get maxQueued(): number {
    return Math.max(1, Number(process.env.MAX_QUEUED_BROWSERS ?? 4));
  }

  public getStats(): { active: number; queued: number; maxConcurrent: number } {
    return { active: this.active, queued: this.queue.length, maxConcurrent: this.maxConcurrent };
  }

  public async acquire(waitTimeoutMs = 25_000): Promise<() => void> {
    if (this.active < this.maxConcurrent) {
      this.active++;
      return () => this.release();
    }
    if (this.queue.length >= this.maxQueued) {
      throw new Error('Scanner queue is momentarily busy. Try Fast HTTP (~1s) mode or retry in 15 seconds.');
    }
    return new Promise((resolve, reject) => {
      const entry: { resolve: () => void; reject: (err: Error) => void; timer: NodeJS.Timeout } = {
        resolve: () => {
          clearTimeout(entry.timer);
          resolve(() => this.release());
        },
        reject: (err: Error) => {
          clearTimeout(entry.timer);
          reject(err);
        },
        timer: setTimeout(() => {
          const idx = this.queue.indexOf(entry);
          if (idx !== -1) this.queue.splice(idx, 1);
          reject(new Error('Chromium scanner queue timed out. Try Fast HTTP (~1s) mode or retry shortly.'));
        }, waitTimeoutMs),
      };
      this.queue.push(entry);
    });
  }

  private release(): void {
    const next = this.queue.shift();
    if (next) {
      next.resolve();
    } else {
      this.active = Math.max(0, this.active - 1);
    }
  }
}

const browserSemaphore = new BrowserSemaphore();

export function getScannerQueueStats(): { active: number; queued: number; maxConcurrent: number } {
  return browserSemaphore.getStats();
}

export function detectLocalBrowserExecutable(): string | null {
  for (const candidate of BROWSER_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // ignore permission errors
    }
  }
  return null;
}

async function checkOgImageStatus(ogImage: string | null, baseUrl: string): Promise<number | null> {
  if (!ogImage) return null;
  try {
    const resolved = new URL(ogImage, baseUrl).toString();
    // SSRF-hardened check: validates og:image domain & every redirect hop!
    const { response: headRes } = await safeFetch(resolved, { method: 'HEAD', timeoutMs: 5000, maxRedirects: 3 });
    await headRes.body?.cancel().catch(() => undefined);
    if (headRes.status === 405) {
      const { response: getRes } = await safeFetch(resolved, { method: 'GET', timeoutMs: 5000, maxRedirects: 3 });
      await getRes.body?.cancel().catch(() => undefined);
      return getRes.status;
    }
    return headRes.status;
  } catch {
    return 0;
  }
}

function buildIssuesAndScore(report: Omit<AuditReport, 'score' | 'grade' | 'summary' | 'issues'>): {
  score: number;
  grade: AuditReport['grade'];
  summary: AuditReport['summary'];
  issues: AuditIssue[];
} {
  const issues: AuditIssue[] = [];
  let score = 100;

  const push = (issue: AuditIssue, penalty: number) => {
    issues.push(issue);
    score = Math.max(0, score - penalty);
  };

  // 1. HTTP availability
  if (report.httpStatus === null || report.httpStatus >= 400) {
    push(
      {
        id: 'http-status-error',
        severity: 'critical',
        category: 'performance',
        title: `Landing page returned HTTP ${report.httpStatus ?? 'Unreachable'}`,
        description: 'Visitors, ad crawlers, and search engines cannot load this page reliably.',
        fix: 'Inspect origin server health, DNS, CDN rules, and SSL configuration immediately.',
        evidence: `HTTP ${report.httpStatus ?? 'Network failure'}`,
      },
      45
    );
  } else {
    push(
      {
        id: 'http-status-ok',
        severity: 'pass',
        category: 'performance',
        title: `Page responds cleanly with HTTP ${report.httpStatus}`,
        description: `Reachable in ${report.ttfbMs ?? report.durationMs}ms.`,
        fix: 'No action needed.',
      },
      0
    );
  }

  // 2. robots.txt / noindex revenue killers
  if (report.robots.isNoindex) {
    push(
      {
        id: 'meta-noindex-leak',
        severity: 'critical',
        category: 'seo',
        title: 'CRITICAL: Page has active "noindex" directive',
        description:
          'Search engines are explicitly instructed to drop this page from Google search results—often caused by staging settings pushed to production.',
        fix: 'Remove "noindex" from <meta name="robots"> and any X-Robots-Tag HTTP response header.',
        evidence: `meta="${report.robots.metaRobots ?? 'none'}", X-Robots-Tag="${report.robots.xRobotsTag ?? 'none'}"`,
      },
      35
    );
  }
  if (report.robots.blocksGooglebot || report.robots.blocksAllCrawlers) {
    push(
      {
        id: 'robots-blocks-root',
        severity: 'critical',
        category: 'seo',
        title: 'CRITICAL: robots.txt blocks Googlebot from crawling "/"',
        description: 'Your robots.txt contains a root-level Disallow rule blocking organic crawling and ad landing page verification.',
        fix: 'Update /robots.txt to remove "Disallow: /" for User-agent: * / Googlebot.',
        evidence: report.robots.disallowedRootPaths.join('; '),
      },
      35
    );
  } else if (!report.robots.isNoindex) {
    push(
      {
        id: 'indexability-healthy',
        severity: 'pass',
        category: 'seo',
        title: 'Indexability clear (no accidental noindex or root robots block)',
        description: 'Googlebot can crawl and index this page.',
        fix: 'Keep monitoring on deploys so staging rules never leak to production.',
      },
      0
    );
  }

  // 3. Tracking & Consent Mode v2 analysis
  const hasAnalytics = report.tags.some((t) => t.category === 'analytics' || t.category === 'tag-manager');
  if (!hasAnalytics) {
    push(
      {
        id: 'no-analytics-detected',
        severity: 'warning',
        category: 'tracking',
        title: 'No analytics or Tag Manager detected',
        description: 'No GA4, GTM, Plausible, PostHog, or Segment tag was detected on initial load.',
        fix: 'Verify your analytics container is installed in <head> or confirm if blocked by a server-side proxy.',
      },
      10
    );
  } else {
    const names = report.tags
      .filter((t) => t.category !== 'cmp')
      .map((t) => (t.ids.length ? `${t.vendor} (${t.ids.slice(0, 2).join(', ')})` : t.vendor));
    push(
      {
        id: 'tags-detected',
        severity: 'pass',
        category: 'tracking',
        title: `Detected ${names.length} marketing/analytics tag(s)`,
        description: names.join(' · '),
        fix: 'Baseline these tag IDs in a TagDrift monitor to get alerted if any disappear after a deploy.',
      },
      0
    );
  }

  const gtmTag = report.tags.find((t) => t.vendor === 'Google Tag Manager');
  if (gtmTag && gtmTag.ids.length > 1) {
    push(
      {
        id: 'multiple-gtm-containers',
        severity: 'warning',
        category: 'tracking',
        title: `Multiple GTM containers detected (${gtmTag.ids.join(', ')})`,
        description: 'Multiple Google Tag Manager containers can cause duplicate conversion counting and inflated ad ROAS.',
        fix: 'Audit both containers to ensure PageView and Purchase events are not double-fired.',
      },
      8
    );
  }

  // Only flag pre-consent ad leak as critical when a CMP banner was actually visible (avoids false positives on US-geo hidden EU CMP stubs)
  if (report.consentMode.preConsentAdBeacons.length > 0 && report.cmpDetected.length > 0) {
    const bannerShown = Boolean(report.consentMode.cmpBannerVisible);
    push(
      {
        id: 'pre-consent-ad-leak',
        severity: bannerShown ? 'critical' : 'info',
        category: 'consent',
        title: bannerShown
          ? 'Ad pixels fired BEFORE cookie consent was granted'
          : 'CMP script detected; ad pixels fired on load (check EU geo-targeting)',
        description: bannerShown
          ? 'A visible cookie banner was rendered, yet paid-ad tracking beacons fired before clicking Accept—risking GDPR/DMA non-compliance.'
          : `A CMP script (${report.cmpDetected.join(', ')}) was detected without a visible banner from this scan region (${report.scanRegion ?? 'default'}). If geo-scoped to EU/UK only, this may be expected.`,
        fix: 'Gate Meta/TikTok/LinkedIn tags in GTM behind Consent Initialization / CMP marketing consent triggers for EU/UK visitors.',
        evidence: report.consentMode.preConsentAdBeacons.slice(0, 4).join('; '),
      },
      bannerShown ? 18 : 0
    );
  }

  if (report.consentMode.decoded && report.consentMode.decoded.isValid) {
    const decoded = report.consentMode.decoded;
    if (decoded.verdict === 'unconfigured') {
      push(
        {
          id: 'consent-mode-unconfigured',
          severity: 'warning',
          category: 'consent',
          title: 'Google Consent Mode v2 is not configured (all "l")',
          description: decoded.explanation,
          fix: 'Initialize gtag("consent", "default", { ad_storage, analytics_storage, ad_user_data, ad_personalization }) before loading GTM/GA4.',
          evidence: `gcd=${decoded.rawGcd ?? 'none'} gcs=${decoded.rawGcs ?? 'none'}`,
        },
        12
      );
    } else if (
      report.consentMode.acceptButtonClicked &&
      report.consentMode.postAcceptGcs === 'G100'
    ) {
      push(
        {
          id: 'consent-stuck-g100',
          severity: 'critical',
          category: 'consent',
          title: 'Consent Mode stayed DENIED (G100) after clicking Accept',
          description:
            'Your CMP banner was accepted and a new GA4 beacon fired, yet Google Analytics signals remained denied (G100). Google Ads conversions are likely being dropped.',
          fix: 'Ensure your CMP triggers gtag("consent", "update", { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" }).',
          evidence: `Pre: ${report.consentMode.gcsValues.join(', ') || 'none'} -> Post-Accept: ${report.consentMode.postAcceptGcs}`,
        },
        22
      );
    } else {
      push(
        {
          id: 'consent-mode-observed',
          severity: decoded.warnings.length > 0 ? 'info' : 'pass',
          category: 'consent',
          title: `Consent Mode observed: ${decoded.headline}`,
          description: decoded.warnings[0] ?? decoded.explanation,
          fix: 'Monitor Consent Mode gcd/gcs continuously so CMP updates cannot silently regress tracking.',
          evidence: `gcd=${decoded.rawGcd ?? 'none'} gcs=${decoded.rawGcs ?? 'none'}`,
        },
        0
      );
    }
  }

  // 4. Runtime JS errors & broken requests
  if (report.runtime.pageErrors.length > 0) {
    push(
      {
        id: 'js-page-errors',
        severity: 'warning',
        category: 'runtime',
        title: `${report.runtime.pageErrors.length} uncaught JavaScript runtime error(s)`,
        description: 'Uncaught JS exceptions can break checkout buttons, lead forms, or tracking tags.',
        fix: 'Inspect the stack traces below and fix uncaught exceptions before shipping.',
        evidence: report.runtime.pageErrors.slice(0, 3).join(' | '),
      },
      12
    );
  }
  const brokenScripts = report.runtime.failedRequests.filter(
    (r) => (r.status !== null && r.status >= 400) || r.resourceType === 'script'
  );
  if (brokenScripts.length > 0) {
    push(
      {
        id: 'broken-network-assets',
        severity: 'warning',
        category: 'runtime',
        title: `${brokenScripts.length} broken script or 4xx/5xx sub-resource(s)`,
        description: 'Failed network assets can silently stop pixels, checkout scripts, or API calls.',
        fix: 'Verify asset URLs, CORS policies, and third-party CDN endpoints.',
        evidence: brokenScripts
          .slice(0, 3)
          .map((r) => `${r.status ?? 'ERR'} ${r.resourceType}: ${r.url.slice(0, 90)}`)
          .join(' | '),
      },
      10
    );
  }

  // 5. On-page SEO & Social sharing
  if (!report.seo.title) {
    push(
      {
        id: 'missing-title',
        severity: 'warning',
        category: 'seo',
        title: 'Missing <title> tag',
        description: 'Search results and browser tabs lack a proper page title.',
        fix: 'Add a unique 45–60 character <title> inside <head>.',
      },
      8
    );
  }
  if (!report.seo.metaDescription) {
    push(
      {
        id: 'missing-meta-desc',
        severity: 'info',
        category: 'seo',
        title: 'Missing meta description',
        description: 'Google and AI search previews will auto-generate snippet text.',
        fix: 'Add a concise 120–155 character <meta name="description">.',
      },
      3
    );
  }
  if (
    report.seo.ogImage &&
    report.seo.ogImageStatus !== null &&
    (report.seo.ogImageStatus === 0 || report.seo.ogImageStatus >= 400)
  ) {
    push(
      {
        id: 'broken-og-image',
        severity: 'warning',
        category: 'seo',
        title: `Broken OpenGraph social preview image (HTTP ${report.seo.ogImageStatus})`,
        description: 'Links shared on Slack, X, LinkedIn, and iMessage will render with a blank preview card.',
        fix: 'Restore the og:image URL so it returns HTTP 200.',
        evidence: report.seo.ogImage,
      },
      7
    );
  }

  // 6. HTTPS & Security headers
  if (!report.httpsEnabled) {
    push(
      {
        id: 'no-https',
        severity: 'critical',
        category: 'security',
        title: 'Site did not load over HTTPS',
        description: 'Browsers mark HTTP checkout and login forms as "Not Secure", killing conversions.',
        fix: 'Enable TLS/SSL and enforce 301 redirect from HTTP to HTTPS.',
      },
      25
    );
  } else if (!report.securityHeaders.hsts) {
    push(
      {
        id: 'missing-hsts',
        severity: 'info',
        category: 'security',
        title: 'Strict-Transport-Security (HSTS) header not set',
        description: 'Adding HSTS prevents protocol downgrade attacks.',
        fix: 'Add Strict-Transport-Security: max-age=31536000; includeSubDomains.',
      },
      2
    );
  }

  const grade: AuditReport['grade'] =
    score >= 90 ? 'A' : score >= 78 ? 'B' : score >= 62 ? 'C' : score >= 45 ? 'D' : 'F';

  const summary = {
    critical: issues.filter((i) => i.severity === 'critical').length,
    warning: issues.filter((i) => i.severity === 'warning').length,
    info: issues.filter((i) => i.severity === 'info').length,
    pass: issues.filter((i) => i.severity === 'pass').length,
  };

  return { score, grade, summary, issues };
}

export function createOutageAuditReport(url: string, errorMessage: string, mode: ScanMode): AuditReport {
  let hostname = url;
  try {
    hostname = new URL(url).hostname;
  } catch {
    // fallback
  }
  const base = {
    id: crypto.randomBytes(6).toString('hex'),
    url,
    finalUrl: url,
    hostname,
    scannedAt: new Date().toISOString(),
    scanMode: mode,
    scanRegion: process.env.FLY_REGION || process.env.SCAN_REGION || 'local',
    durationMs: 0,
    httpStatus: null,
    ttfbMs: null,
    httpsEnabled: url.startsWith('https://'),
    securityHeaders: { hsts: false, csp: false, xFrameOptions: false, xContentTypeOptions: false },
    tags: [],
    cmpDetected: [],
    consentMode: {
      gcsValues: [],
      gcdValues: [],
      decoded: null,
      preConsentAdBeacons: [],
      postAcceptGcs: null,
      postAcceptGcd: null,
      acceptButtonClicked: false,
      cmpBannerVisible: false,
    },
    robots: {
      robotsUrl: `${url.replace(/\/$/, '')}/robots.txt`,
      reachable: false,
      statusCode: null,
      blocksAllCrawlers: false,
      blocksGooglebot: false,
      disallowedRootPaths: [],
      sitemaps: [],
      metaRobots: null,
      xRobotsTag: null,
      isNoindex: false,
      isNofollow: false,
      rawSnippet: '',
    },
    seo: {
      title: null,
      titleLength: 0,
      metaDescription: null,
      canonical: null,
      h1Count: 0,
      ogTitle: null,
      ogDescription: null,
      ogImage: null,
      ogImageStatus: null,
      twitterCard: null,
      structuredDataTypes: [],
    },
    runtime: {
      consoleErrors: [],
      pageErrors: [`Site unreachable: ${errorMessage.slice(0, 240)}`],
      failedRequests: [],
      totalRequests: 0,
    },
  };
  const { score, grade, summary, issues } = buildIssuesAndScore(base);
  return { ...base, score, grade, summary, issues };
}

export async function runSiteAudit(
  rawUrl: string,
  requestedMode: ScanMode = 'browser'
): Promise<AuditReport> {
  const validated = await validatePublicUrl(rawUrl);
  const startTime = Date.now();
  const auditId = crypto.randomBytes(6).toString('hex');
  const executablePath = requestedMode === 'browser' ? detectLocalBrowserExecutable() : null;
  const effectiveMode: ScanMode = requestedMode === 'browser' && executablePath ? 'browser' : 'fast';
  const scanRegion = process.env.FLY_REGION || process.env.SCAN_REGION || 'local';

  const collector = new TagCollector();
  const runtime: RuntimeDiagnostics = {
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    totalRequests: 0,
  };

  let finalUrl = validated.toString();
  let httpStatus: number | null = null;
  let ttfbMs: number | null = null;
  let html = '';
  let xRobotsTag: string | null = null;
  let securityHeaders = {
    hsts: false,
    csp: false,
    xFrameOptions: false,
    xContentTypeOptions: false,
  };
  let acceptButtonClicked = false;
  let cmpBannerVisible = false;
  let postAcceptGcs: string | null = null;
  let postAcceptGcd: string | null = null;

  if (effectiveMode === 'browser' && executablePath) {
    const releaseBrowserSlot = await browserSemaphore.acquire(25_000);
    const timeoutMs = Number(process.env.SCAN_TIMEOUT_MS ?? 22000);
    const hostValidationCache = new Map<string, boolean>();

    let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
    try {
      browser = await chromium.launch({
        executablePath,
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      });
      const context = await browser.newContext({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 TagDrift/1.0',
        viewport: { width: 1366, height: 850 },
        ignoreHTTPSErrors: false,
      });
      const page = await context.newPage();
      let consentAcceptedYet = false;
      const postAcceptGcsList: string[] = [];
      const postAcceptGcdList: string[] = [];

      // SSRF route guard + heavy asset blocker (~40% lower RAM, 2x faster, blocks internal/redirect SSRF)
      await page.route('**/*', async (route) => {
        const req = route.request();
        const rUrl = req.url();
        const rType = req.resourceType();

        // Allow harmless inline data/blob URLs
        if (rUrl.startsWith('data:') || rUrl.startsWith('blob:') || rUrl.startsWith('about:')) {
          await route.continue();
          return;
        }
        // Block non-HTTP schemes (file://, chrome://, ftp://)
        if (!rUrl.startsWith('http://') && !rUrl.startsWith('https://')) {
          await route.abort('blockedbyclient');
          return;
        }

        // Validate host against SSRF guard (cached per hostname within this scan)
        try {
          const parsed = new URL(rUrl);
          const hostKey = parsed.hostname.toLowerCase();
          let allowed = hostValidationCache.get(hostKey);
          if (allowed === undefined) {
            try {
              await validatePublicUrl(rUrl);
              allowed = true;
            } catch {
              allowed = false;
            }
            hostValidationCache.set(hostKey, allowed);
          }
          if (!allowed) {
            await route.abort('blockedbyclient');
            return;
          }
        } catch {
          await route.abort('blockedbyclient');
          return;
        }

        // Abort heavy visual-only media/fonts (keep document, script, xhr, fetch, ping, stylesheet for CMP visibility)
        if (rType === 'media' || rType === 'font' || (rType === 'image' && !rUrl.includes('/tr') && !rUrl.includes('/collect'))) {
          await route.abort();
          return;
        }

        await route.continue();
      });

      page.on('request', (req) => {
        const u = req.url();
        runtime.totalRequests++;
        collector.inspectNetworkUrl(u, consentAcceptedYet);
        if (consentAcceptedYet && (u.includes('/g/collect') || u.includes('google-analytics.com') || u.includes('doubleclick.net'))) {
          try {
            const parsed = new URL(u);
            const gcs = parsed.searchParams.get('gcs');
            const gcd = parsed.searchParams.get('gcd');
            if (gcs) postAcceptGcsList.push(gcs.toUpperCase());
            if (gcd) postAcceptGcdList.push(gcd.toLowerCase());
          } catch {
            // ignore
          }
        }
      });
      page.on('response', (res) => {
        const st = res.status();
        if (st >= 400 && runtime.failedRequests.length < 25) {
          runtime.failedRequests.push({
            url: res.url(),
            status: st,
            resourceType: res.request().resourceType(),
          });
        }
      });
      page.on('requestfailed', (req) => {
        const reason = req.failure()?.errorText ?? 'failed';
        // Ignore our intentional media/font aborts
        if (reason.includes('ERR_FAILED') && (req.resourceType() === 'image' || req.resourceType() === 'font' || req.resourceType() === 'media')) {
          return;
        }
        if (runtime.failedRequests.length < 25) {
          runtime.failedRequests.push({
            url: req.url(),
            status: null,
            resourceType: req.resourceType(),
            reason,
          });
        }
      });
      page.on('console', (msg) => {
        if (msg.type() === 'error' && runtime.consoleErrors.length < 20) {
          runtime.consoleErrors.push(msg.text().slice(0, 300));
        }
      });
      page.on('pageerror', (err) => {
        if (runtime.pageErrors.length < 20) {
          runtime.pageErrors.push(err.message.slice(0, 300));
        }
      });

      const navStart = Date.now();
      const response = await page.goto(validated.toString(), {
        waitUntil: 'domcontentloaded',
        timeout: timeoutMs,
      });
      ttfbMs = Date.now() - navStart;
      await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => undefined);
      await page.waitForTimeout(1000);

      finalUrl = page.url();
      // Final SSRF check on navigated URL
      await validatePublicUrl(finalUrl);

      httpStatus = response?.status() ?? null;
      const headers = response?.headers() ?? {};
      xRobotsTag = headers['x-robots-tag'] ?? null;
      securityHeaders = {
        hsts: Boolean(headers['strict-transport-security']),
        csp: Boolean(headers['content-security-policy']),
        xFrameOptions: Boolean(headers['x-frame-options']),
        xContentTypeOptions: Boolean(headers['x-content-type-options']),
      };

      html = (await page.content()).slice(0, 2 * 1024 * 1024);
      collector.inspectHtml(html);

      // Check for a genuinely visible CMP accept button (broad EU + Shopify coverage)
      if (collector.cmpDetected.size > 0 || collector.gcsValues.has('G100')) {
        const acceptSelectors = [
          '#onetrust-accept-btn-handler',
          '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll',
          '.cky-btn-accept',
          '#shopify-pc__banner__btn-accept',
          '.cmplz-accept',
          '#didomi-notice-agree-button',
          'button:has-text("Accept All")',
          'button:has-text("Accept all")',
          'button:has-text("Allow all")',
          'button:has-text("Alle akzeptieren")',
          'button:has-text("Tout accepter")',
        ];
        for (const sel of acceptSelectors) {
          const btn = page.locator(sel).first();
          const visible = await btn.isVisible({ timeout: 350 }).catch(() => false);
          if (visible) {
            cmpBannerVisible = true;
            consentAcceptedYet = true;
            acceptButtonClicked = true;
            await btn.click({ timeout: 1500 }).catch(() => undefined);
            await page.waitForTimeout(1600);
            // ONLY record post-accept consent if a NEW beacon actually fired after click!
            if (postAcceptGcsList.length > 0) {
              postAcceptGcs = postAcceptGcsList[postAcceptGcsList.length - 1] ?? null;
            }
            if (postAcceptGcdList.length > 0) {
              postAcceptGcd = postAcceptGcdList[postAcceptGcdList.length - 1] ?? null;
            }
            break;
          }
        }
      }
    } finally {
      if (browser) await browser.close().catch(() => undefined);
      releaseBrowserSlot();
    }
  } else {
    // Fast HTTP scanner mode — SSRF-hardened redirect loop + 2MB body cap
    const navStart = Date.now();
    const { response: res, finalUrl: resolvedFinal } = await safeFetch(validated.toString(), {
      timeoutMs: 14000,
      maxRedirects: 5,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; TagDriftBot/1.0; +https://tagdrift.dev)',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    ttfbMs = Date.now() - navStart;
    finalUrl = resolvedFinal;
    httpStatus = res.status;
    xRobotsTag = res.headers.get('x-robots-tag');
    securityHeaders = {
      hsts: Boolean(res.headers.get('strict-transport-security')),
      csp: Boolean(res.headers.get('content-security-policy')),
      xFrameOptions: Boolean(res.headers.get('x-frame-options')),
      xContentTypeOptions: Boolean(res.headers.get('x-content-type-options')),
    };
    html = await readTextLimited(res, 2 * 1024 * 1024);
    runtime.totalRequests = 1;
    collector.inspectHtml(html);
  }

  const finalParsed = new URL(finalUrl);
  const { seo, metaRobots } = extractSeoFromHtml(html);
  const [robots, ogImageStatus] = await Promise.all([
    fetchAndCheckRobots(finalParsed, metaRobots, xRobotsTag),
    checkOgImageStatus(seo.ogImage, finalUrl),
  ]);
  seo.ogImageStatus = ogImageStatus;

  const gcsValues = Array.from(collector.gcsValues);
  const gcdValues = Array.from(collector.gcdValues);
  const latestGcd = postAcceptGcd ?? gcdValues[gcdValues.length - 1] ?? null;
  const latestGcs = postAcceptGcs ?? gcsValues[gcsValues.length - 1] ?? null;
  const decodedConsent = latestGcd || latestGcs ? decodeConsentMode({ gcd: latestGcd, gcs: latestGcs }) : null;

  const baseReport = {
    id: auditId,
    url: validated.toString(),
    finalUrl,
    hostname: finalParsed.hostname,
    scannedAt: new Date().toISOString(),
    scanMode: effectiveMode,
    scanRegion,
    durationMs: Date.now() - startTime,
    httpStatus,
    ttfbMs,
    httpsEnabled: finalParsed.protocol === 'https:',
    securityHeaders,
    tags: collector.toArray(),
    cmpDetected: Array.from(collector.cmpDetected),
    consentMode: {
      gcsValues,
      gcdValues,
      decoded: decodedConsent,
      preConsentAdBeacons: Array.from(collector.preConsentAdBeacons),
      postAcceptGcs,
      postAcceptGcd,
      acceptButtonClicked,
      cmpBannerVisible,
    },
    robots,
    seo,
    runtime,
  };

  const { score, grade, summary, issues } = buildIssuesAndScore(baseReport);

  return {
    ...baseReport,
    score,
    grade,
    summary,
    issues,
  };
}
