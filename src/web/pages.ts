import type { AdminStats, AuditReport, AuthUser, DriftChange, DriftEventRecord, MonitorRecord, WorkspacePlan } from '../types.js';
import { escapeHtml, renderLayout } from './layout.js';
import { COMPARE_PAGES, INTEGRATION_PAGES, type ComparePageData, type IntegrationPageData } from './seoData.js';

function scoreColor(score: number): string {
  if (score >= 85) return '#3ecf8e';
  if (score >= 65) return '#f5a623';
  return '#ff5c5c';
}

function severityPill(severity: string): string {
  const cls =
    severity === 'critical'
      ? 'pill-critical'
      : severity === 'warning'
        ? 'pill-warning'
        : severity === 'pass'
          ? 'pill-pass'
          : 'pill-info';
  return `<span class="pill ${cls}">${escapeHtml(severity.toUpperCase())}</span>`;
}

function buildPlainEnglishSummary(report: AuditReport): string {
  const parts: string[] = [];
  if (report.robots.isNoindex || report.robots.blocksGooglebot) {
    parts.push('Urgent: Google is currently blocked from indexing this page—fix robots/noindex right away so search traffic does not drop.');
  } else {
    parts.push('Search visibility looks clear—Google can crawl and index this page.');
  }

  const marketingCount = report.tags.filter((t) => t.category !== 'cmp').length;
  if (marketingCount > 0) {
    parts.push(`We found ${marketingCount} active analytics/ad tag(s) firing on the page.`);
  } else {
    parts.push('No analytics or ad pixels were detected—double-check if your tracking snippet is installed.');
  }

  if (report.consentMode.decoded?.verdict === 'unconfigured') {
    parts.push('Note: Google Consent Mode v2 is not set up yet (fine outside Europe, but required for EU/UK Google Ads remarketing).');
  } else if (report.summary.critical > 0) {
    parts.push(`There are ${report.summary.critical} critical issue(s) below that could silently cost you ad conversions or traffic.`);
  } else if (report.summary.warning > 0) {
    parts.push(`Overall healthy, with ${report.summary.warning} minor warning(s) worth reviewing below.`);
  } else {
    parts.push('Everything checked passed cleanly—save this as a free monitor baseline so we alert you if a future deploy breaks anything.');
  }
  return parts.join(' ');
}

export function renderHomePage(params: {
  appUrl: string;
  browserAvailable: boolean;
  recentAudits: Array<{
    id: string;
    url: string;
    hostname: string;
    score: number;
    grade: string;
    scanMode: string;
    scannedAt: string;
  }>;
  waitlistCount?: number;
  currentUser?: AuthUser | null;
}): string {
  const recentHtml = params.recentAudits.length
    ? `<section class="section section-divider" style="padding:40px 0;">
        <div class="container">
          <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:18px;gap:12px;flex-wrap:wrap;">
            <div>
              <div class="eyebrow" style="margin-bottom:6px;"><span class="eyebrow-dot"></span>PRIVATE WORKSPACE HISTORY</div>
              <h2 style="margin:0;font-size:1.35rem;letter-spacing:-0.02em;">Your Recent Scans</h2>
            </div>
            <a href="/dashboard" class="btn btn-secondary btn-sm">Open Monitors Dashboard →</a>
          </div>
          <div class="grid-3">
            ${params.recentAudits
              .slice(0, 6)
              .map(
                (a) => `<a href="/report/${escapeHtml(a.id)}" class="card" style="display:block;color:inherit;text-decoration:none;padding:18px 20px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
                    <strong style="font-size:0.96rem;word-break:break-all;">${escapeHtml(a.hostname)}</strong>
                    <span class="pill" style="color:${scoreColor(a.score)};border-color:${scoreColor(a.score)}44;background:${scoreColor(a.score)}16;">${a.score}/100 · ${escapeHtml(a.grade)}</span>
                  </div>
                  <div class="dim mono" style="font-size:12px;margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(a.url)}</div>
                  <div class="dim" style="font-size:11.5px;margin-top:8px;display:flex;justify-content:space-between;">
                    <span>${escapeHtml(a.scanMode.toUpperCase())} scan</span>
                    <span>View report →</span>
                  </div>
                </a>`
              )
              .join('')}
          </div>
        </div>
      </section>`
    : '';

  const body = `
    <section style="padding:48px 0 40px;text-align:center;">
      <div class="container">
        <a href="#community" class="pill" style="padding:6px 14px;background:rgba(255,255,255,0.035);border-color:rgba(255,255,255,0.12);color:#e2e8f0;font-family:var(--font-sans);font-size:12.5px;">
          <span class="pulse-dot"></span>
          <span>100% Free Open Access · ${params.browserAvailable ? 'Live Chromium + Consent Mode v2 Scanner' : 'Live Fast Tag & SEO Scanner'}</span>
        </a>

        <h1 class="hero-title">Catch tracking &amp; SEO drift before revenue drops.</h1>
        <p class="muted" style="font-size:1.05rem;max-width:650px;margin:0 auto 26px;line-height:1.58;text-wrap:balance;">
          Free live checks for <strong style="color:var(--text);font-weight:500;">GA4, Meta Pixel, Google Consent Mode v2</strong> (<code>gcd</code>/<code>gcs</code>), and accidental <code>noindex</code> leaks—with instant <strong style="color:var(--text);font-weight:500;">Email, Slack, Discord &amp; n8n</strong> alerts. No login or card required.
        </p>

        <form id="auditForm" class="command-bar">
          <div class="command-input-wrap">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#8a8f98" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="2" y1="12" x2="22" y2="12"></line>
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
            </svg>
            <input id="auditUrl" type="text" placeholder="Enter website (e.g. shopify.com)" required autocomplete="url" />
            <button type="button" id="slashFocusBtn" class="kbd" title="Press / to focus scanner">/</button>
          </div>
          <select id="auditMode" aria-label="Scan Mode">
            <option value="browser" ${params.browserAvailable ? 'selected' : ''}>Chromium Deep Scan</option>
            <option value="fast" ${!params.browserAvailable ? 'selected' : ''}>Fast HTTP (~1s)</option>
          </select>
          <button id="auditBtn" type="submit" class="btn btn-primary">Run Free Audit →</button>
        </form>

        <div style="max-width:720px;margin:0 auto;">
          <div id="auditStatus" class="status-banner"></div>
          <div style="display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap;margin-top:14px;">
            <span class="dim" style="font-size:12.5px;">Try live:</span>
            <button type="button" class="btn btn-secondary btn-sm sample-url" data-url="https://shopify.com">shopify.com</button>
            <button type="button" class="btn btn-secondary btn-sm sample-url" data-url="https://stripe.com">stripe.com</button>
            <button type="button" class="btn btn-secondary btn-sm sample-url" data-url="https://linear.app">linear.app</button>
            <button type="button" class="btn btn-secondary btn-sm sample-url" data-url="https://example.com">example.com</button>
          </div>
          <div class="dim" style="font-size:11.5px;margin-top:10px;">
            Only inspect websites you own or are authorized to test · Technical diagnostics only, not legal or GDPR advice (<a href="/terms">Terms</a> · <a href="/privacy">Privacy</a>).
          </div>
        </div>

        <!-- Interactive Hero Live Telemetry Window -->
        <div class="preview-frame fade-bottom">
          <div class="preview-chrome">
            <div style="display:flex;align-items:center;gap:12px;min-width:0;">
              <div class="chrome-dots"><span></span><span></span><span></span></div>
              <span class="mono" style="font-size:11.5px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">tagdrift://monitor/live-diff</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
              <span class="pill pill-pass" style="padding:2px 8px;font-size:10.5px;">● LIVE ENGINE</span>
              <button type="button" id="cmdKBtn" class="kbd" title="Jump to URL scanner (Ctrl+K / ⌘K)">⌘K</button>
            </div>
          </div>
          <div class="preview-body">
            <div class="preview-rail">
              <div class="dim mono" style="font-size:10.5px;letter-spacing:0.06em;text-transform:uppercase;padding:4px 8px 8px;">Interactive Demo</div>
              <div class="rail-item active" data-demo="drift">
                <span class="mono">store.example.com</span>
                <span class="pill pill-critical" style="padding:1px 6px;font-size:10px;">DRIFT</span>
              </div>
              <div class="rail-item" data-demo="healthy">
                <span class="mono">checkout.saas.io</span>
                <span class="pill pill-pass" style="padding:1px 6px;font-size:10px;">98/100</span>
              </div>
              <div class="rail-item" data-demo="consent">
                <span class="mono">shop.eu-brand.de</span>
                <span class="pill pill-warning" style="padding:1px 6px;font-size:10px;">G100</span>
              </div>
              <div style="margin-top:14px;padding:10px;border-radius:10px;background:rgba(99,102,241,0.08);border:1px solid rgba(99,102,241,0.20);font-size:11.5px;color:#c7d2fe;">
                Click any site above to preview drift diffs, or enter your own URL free above.
              </div>
            </div>

            <div class="preview-main" id="heroPreviewPane">
              <div>
                <div class="eyebrow" style="margin-bottom:8px;">CONSENT MODE V2 MATRIX</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
                  <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_storage</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
                  <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">analytics_storage</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
                  <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_user_data</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
                  <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_personalization</div><div style="margin-top:4px;"><span class="pill pill-warning">NOT SET (l)</span></div></div>
                </div>
                <div class="mono dim" style="font-size:11.5px;padding:8px 10px;border-radius:8px;background:#080a0f;border:1px solid var(--border);word-break:break-all;">
                  GET /g/collect?v=2&amp;tid=<span style="color:#a5b4fc;">G-W6NECZNE63</span>&amp;gcd=<span style="color:#3ecf8e;">13r3r3r3l5</span>
                </div>
              </div>

              <div>
                <div class="eyebrow" style="margin-bottom:8px;">LIVE DEPLOY DRIFT DIFF</div>
                <div style="background:#080a0f;border:1px solid var(--border);border-radius:11px;padding:12px;font-family:var(--font-mono);font-size:12px;line-height:1.75;">
                  <div style="color:#ff8a8a;background:rgba(255,92,92,0.10);padding:2px 8px;border-radius:6px;margin-bottom:4px;">- &lt;meta name="robots" content="noindex"&gt;</div>
                  <div style="color:#ff8a8a;background:rgba(255,92,92,0.10);padding:2px 8px;border-radius:6px;margin-bottom:4px;">- GTM-TZ26LP8 missing from &lt;head&gt;</div>
                  <div style="color:#6ee7b7;background:rgba(62,207,142,0.09);padding:2px 8px;border-radius:6px;margin-bottom:4px;">+ Meta Pixel 1904241839800487 PageView OK</div>
                  <div style="color:#7dd3fc;padding:2px 8px;">→ Slack #marketing-ops alerted in 1.4s</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    ${recentHtml}

    <section class="section section-divider">
      <div class="container">
        <div style="max-width:680px;margin-bottom:28px;">
          <div class="eyebrow"><span class="eyebrow-dot"></span>FIG 0.1 — SILENT REVENUE PROTECTION</div>
          <h2 class="two-tone-h2">Built for invisible failures. <span>Everything screenshot monitors miss.</span></h2>
          <p class="muted" style="margin:0;">Your storefront can look visually identical while GA4 stops firing, Consent Mode freezes in <code>G100</code>, or a deploy accidentally de-indexes your entire site.</p>
        </div>

        <div class="bento-grid">
          <div class="card col-7" style="background:radial-gradient(circle at 12% 18%, rgba(99,102,241,0.16), transparent 55%), linear-gradient(180deg, rgba(20,22,32,0.9), rgba(12,13,20,0.96));">
            <div class="eyebrow">FIG 0.1 · CONSENT MODE V2</div>
            <h3 style="margin:0 0 8px;font-size:1.22rem;letter-spacing:-0.02em;">Live <code>gcd</code> &amp; <code>gcs</code> network verification</h3>
            <p class="muted" style="margin:0 0 18px;font-size:14px;max-width:520px;">
              Real headless Chromium intercepts live GA4 collect beacons, decodes all 4 Consent Mode v2 parameters (including 12-char extended strings), and flags pre-consent GDPR pixel leaks automatically.
            </p>
            <div class="mockup-lift" style="background:#080a0f;border:1px solid var(--border);border-radius:12px;padding:14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:11.5px;gap:8px;flex-wrap:wrap;">
                <span class="mono" style="color:#a5b4fc;word-break:break-all;">collect?v=2&amp;gcs=G111&amp;gcd=13r3r3r3r5</span>
                <span class="pill pill-pass">200 OK</span>
              </div>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:8px;">
                <div style="padding:8px;border-radius:8px;background:#10131d;border:1px solid var(--border);text-align:center;"><div class="dim mono" style="font-size:10px;">ad_storage</div><div style="color:#3ecf8e;font-weight:600;font-size:12px;margin-top:3px;">p → r</div></div>
                <div style="padding:8px;border-radius:8px;background:#10131d;border:1px solid var(--border);text-align:center;"><div class="dim mono" style="font-size:10px;">analytics</div><div style="color:#3ecf8e;font-weight:600;font-size:12px;margin-top:3px;">p → r</div></div>
                <div style="padding:8px;border-radius:8px;background:#10131d;border:1px solid var(--border);text-align:center;"><div class="dim mono" style="font-size:10px;">ad_user_data</div><div style="color:#3ecf8e;font-weight:600;font-size:12px;margin-top:3px;">p → r</div></div>
                <div style="padding:8px;border-radius:8px;background:#10131d;border:1px solid var(--border);text-align:center;"><div class="dim mono" style="font-size:10px;">ad_pers</div><div style="color:#3ecf8e;font-weight:600;font-size:12px;margin-top:3px;">p → r</div></div>
              </div>
            </div>
          </div>

          <div class="card col-5">
            <div class="eyebrow">FIG 0.2 · INDEXABILITY GUARD</div>
            <h3 style="margin:0 0 8px;font-size:1.22rem;letter-spacing:-0.02em;">Zero accidental <code>noindex</code> deploys</h3>
            <p class="muted" style="margin:0 0 18px;font-size:14px;">
              Catches staging <code>Disallow: /</code> rules, <code>X-Robots-Tag</code> headers, and broken <code>og:image</code> social cards before Google drops your rankings.
            </p>
            <div class="mockup-lift" style="background:#080a0f;border:1px solid var(--border);border-radius:12px;padding:12px 14px;font-family:var(--font-mono);font-size:12px;line-height:1.7;">
              <div class="dim">// /robots.txt diff</div>
              <div style="color:#ff8a8a;">- Disallow: /</div>
              <div style="color:#6ee7b7;">+ Allow: /</div>
              <div style="color:#6ee7b7;">+ Sitemap: /sitemap.xml</div>
            </div>
          </div>

          <div class="card col-4">
            <div class="eyebrow">FIG 0.3 · TAG INVENTORY</div>
            <h3 style="margin:0 0 8px;font-size:1.12rem;">Baseline every pixel ID</h3>
            <p class="muted" style="margin:0 0 16px;font-size:13.5px;">Monitors GA4, GTM, Meta, TikTok, LinkedIn, PostHog, Plausible &amp; Stripe.js.</p>
            <div class="mockup-lift" style="display:flex;flex-direction:column;gap:8px;font-size:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:9px;background:#080a0f;border:1px solid var(--border);"><span><span class="pill pill-indigo">GA4</span> <span class="mono">G-W6NE…</span></span><span style="color:#3ecf8e;" class="mono">FIRED</span></div>
              <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:9px;background:#080a0f;border:1px solid var(--border);"><span><span class="pill pill-info">GTM</span> <span class="mono">GTM-TZ26…</span></span><span style="color:#3ecf8e;" class="mono">1x OK</span></div>
              <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:9px;background:#080a0f;border:1px solid var(--border);"><span><span class="pill pill-warning">META</span> <span class="mono">PageView</span></span><span style="color:#f5a623;" class="mono">CHECK</span></div>
            </div>
          </div>

          <div class="card col-4">
            <div class="eyebrow">FIG 0.4 · WEBHOOK ALERTS</div>
            <h3 style="margin:0 0 8px;font-size:1.12rem;">Slack, Discord &amp; n8n diffs</h3>
            <p class="muted" style="margin:0 0 16px;font-size:13.5px;">Exact Before → After changes routed straight to your team channel.</p>
            <div class="mockup-lift" style="background:#080a0f;border:1px solid var(--border);border-left:3px solid #ff5c5c;border-radius:10px;padding:12px;font-size:12px;">
              <div style="display:flex;justify-content:space-between;margin-bottom:6px;"><strong style="color:#fff;">#tracking-alerts</strong><span class="dim mono">just now</span></div>
              <div class="muted" style="margin-bottom:8px;">CRITICAL drift on <code>/checkout</code>: GA4 tag dropped after deploy.</div>
              <span class="pill pill-critical">View Diff Report →</span>
            </div>
          </div>

          <div class="card col-4">
            <div class="eyebrow">FIG 0.5 · INSTANT TOOLS</div>
            <h3 style="margin:0 0 8px;font-size:1.12rem;">Bookmarkable free utilities</h3>
            <p class="muted" style="margin:0 0 16px;font-size:13.5px;">Zero login required. Debug consent signals &amp; robots rules in 2 seconds.</p>
            <div class="mockup-lift" style="display:flex;flex-direction:column;gap:8px;">
              <a href="/tools/gcd-decoder" class="btn btn-secondary btn-sm" style="justify-content:space-between;"><span>Consent Mode v2 Decoder</span><span class="mono dim">gcd →</span></a>
              <a href="/tools/robots-checker" class="btn btn-secondary btn-sm" style="justify-content:space-between;"><span>robots.txt &amp; noindex Checker</span><span class="mono dim">SEO →</span></a>
              <a href="/dashboard" class="btn btn-accent btn-sm" style="justify-content:space-between;"><span>Private Free Monitors</span><span class="mono">Free →</span></a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section id="mcp" class="section section-divider">
      <div class="container">
        <div class="card" style="padding:28px;background:radial-gradient(ellipse 60% 70% at 88% 20%, rgba(62,207,142,0.10), transparent 60%), linear-gradient(180deg, rgba(18,20,29,0.9), rgba(11,12,18,0.96));">
          <div class="grid-2" style="align-items:center;gap:24px;">
            <div>
              <div class="eyebrow"><span class="eyebrow-dot"></span>FIG 0.6 — MODEL CONTEXT PROTOCOL</div>
              <h2 class="two-tone-h2" style="font-size:1.7rem;">Built for humans &amp; AI agents. <span>Verify production right after shipping.</span></h2>
              <p class="muted" style="font-size:14.5px;margin:0 0 18px;">
                Connect TagDrift's official MCP server to Claude, Cursor, or Antigravity so your coding agent can run <code>audit_website</code>, <code>decode_consent_mode</code>, and <code>check_robots_noindex</code> directly from your IDE.
              </p>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button type="button" id="copyMcpBtn" class="btn btn-primary btn-sm">Copy MCP Config</button>
                <a href="/integrations/n8n" class="btn btn-secondary btn-sm">n8n &amp; Webhook Docs →</a>
              </div>
            </div>
            <div>
              <pre id="mcpSnippet"><code>{
  "mcpServers": {
    "tagdrift": {
      "command": "node",
      "args": ["dist/mcp/server.js"]
    }
  }
}</code></pre>
              <div class="dim mono" style="font-size:11.5px;margin-top:10px;">
                Tools: <code>audit_website</code> · <code>decode_consent_mode</code> · <code>check_robots_noindex</code> · <code>list_monitors_and_drift</code>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section id="community" class="section section-divider">
      <div class="container">
        <div class="grid-2" style="gap:20px;align-items:stretch;">
          <div class="card" style="background:radial-gradient(circle at 15% 15%, rgba(62,207,142,0.12), transparent 55%), linear-gradient(180deg, rgba(18,21,29,0.92), rgba(11,13,19,0.96));display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <span class="pill pill-pass">100% FREE OPEN ACCESS</span>
              <h2 style="margin:14px 0 8px;font-size:1.55rem;letter-spacing:-0.025em;">Use everything free right now.</h2>
              <p class="muted" style="margin:0 0 18px;font-size:14.5px;">
                No paywalls, no credit card, no account required. Your recurring monitors stay private to your browser workspace automatically.
              </p>
              <ul style="list-style:none;padding:0;margin:0;display:grid;gap:9px;font-size:14px;color:#cbd5e1;">
                <li><span style="color:var(--emerald);margin-right:8px;">✓</span> Unlimited instant Playwright &amp; HTTP site audits</li>
                <li><span style="color:var(--emerald);margin-right:8px;">✓</span> 1-click shareable links &amp; printable PDF client reports</li>
                <li><span style="color:var(--emerald);margin-right:8px;">✓</span> Up to 10 private monitors with Slack / Discord / n8n alerts</li>
                <li><span style="color:var(--emerald);margin-right:8px;">✓</span> Consent Mode v2 decoder, robots checker &amp; MCP server</li>
              </ul>
            </div>
            <div style="margin-top:22px;display:flex;gap:10px;flex-wrap:wrap;">
              <a href="#auditUrl" class="btn btn-primary">Run Free Audit ↑</a>
              <a href="/dashboard" class="btn btn-secondary">Open Monitors Dashboard</a>
            </div>
          </div>

          <div class="card" style="background:radial-gradient(circle at 85% 15%, rgba(99,102,241,0.14), transparent 55%), linear-gradient(180deg, rgba(18,21,29,0.92), rgba(11,13,19,0.96));display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <span class="pill pill-indigo">UPDATES &amp; EARLY ACCESS</span>
              <h2 style="margin:14px 0 8px;font-size:1.55rem;letter-spacing:-0.025em;">Join the builder &amp; agency list.</h2>
              <p class="muted" style="margin:0 0 18px;font-size:14.5px;">
                Get notified as we launch EU/US geo-region consent checks, weekly email digests, team workspaces, and Pro agency tiers.
              </p>
              <form id="waitlistForm" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                <input id="waitlistEmail" type="email" class="input" style="flex:1 1 200px;" placeholder="you@company.com" required />
                <button id="waitlistBtn" type="submit" class="btn btn-accent">Notify Me →</button>
              </form>
              <div id="waitlistStatus" class="status-banner"></div>
            </div>
            <div class="dim" style="margin-top:22px;font-size:12.5px;border-top:1px solid var(--border);padding-top:14px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
              <span>Zero spam. Unsubscribe anytime.</span>
              <span class="mono">${params.waitlistCount ? `${params.waitlistCount} builder(s) joined` : 'Open to developers & agencies'}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  const extraScripts = `<script>
    const form = document.getElementById('auditForm');
    const urlInput = document.getElementById('auditUrl');
    const modeSelect = document.getElementById('auditMode');
    const btn = document.getElementById('auditBtn');
    const statusBox = document.getElementById('auditStatus');

    function focusScanner() {
      urlInput?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => { urlInput?.focus(); urlInput?.select(); }, 80);
    }

    // Real working "/" and Cmd+K / Ctrl+K shortcuts without leaking literal "/" into input
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      const inEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusScanner();
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !inEditable) {
        e.preventDefault();
        e.stopPropagation();
        setTimeout(() => { urlInput?.focus(); }, 0);
      }
    }, true);

    document.getElementById('cmdKBtn')?.addEventListener('click', focusScanner);
    document.getElementById('slashFocusBtn')?.addEventListener('click', focusScanner);

    document.querySelectorAll('.sample-url').forEach(b => {
      b.addEventListener('click', () => {
        urlInput.value = b.dataset.url;
        form.requestSubmit();
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = urlInput.value.trim();
      if (!url) return;
      btn.disabled = true;
      btn.textContent = 'Scanning live...';
      statusBox.className = 'status-banner show loading';
      statusBox.textContent = modeSelect.value === 'browser'
        ? 'Step 1/3: Launching headless Chromium → checking GA4/Meta/GTM tags, Consent Mode v2, robots.txt & JS errors (~8–12s)...'
        : 'Running fast HTTP tag, SEO, OpenGraph, and robots.txt audit (~1s)...';

      try {
        const res = await fetch('/api/audit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, mode: modeSelect.value })
        });
        const data = await res.json();
        if (!res.ok) {
          statusBox.className = 'status-banner show error';
          if (data.recentAuditId) {
            statusBox.innerHTML = '<span>' + tdEsc(data.error || 'Please wait before re-scanning.') + '</span> <a href="/report/' + encodeURIComponent(data.recentAuditId) + '" style="color:#fff;text-decoration:underline;font-weight:600;margin-left:6px;white-space:nowrap;">View latest report →</a>';
          } else {
            statusBox.textContent = 'Audit error: ' + (data.error || 'Audit failed');
          }
          btn.disabled = false;
          btn.textContent = 'Run Free Audit →';
          return;
        }
        window.location.href = '/report/' + data.report.id;
      } catch (err) {
        statusBox.className = 'status-banner show error';
        statusBox.textContent = 'Audit error: ' + err.message;
        btn.disabled = false;
        btn.textContent = 'Run Free Audit →';
      }
    });

    const demoViews = {
      drift: \`
        <div>
          <div class="eyebrow" style="margin-bottom:8px;">CONSENT MODE V2 MATRIX</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_storage</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">analytics_storage</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_user_data</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_personalization</div><div style="margin-top:4px;"><span class="pill pill-warning">NOT SET (l)</span></div></div>
          </div>
          <div class="mono dim" style="font-size:11.5px;padding:8px 10px;border-radius:8px;background:#080a0f;border:1px solid var(--border);word-break:break-all;">GET /g/collect?v=2&amp;tid=<span style="color:#a5b4fc;">G-W6NECZNE63</span>&amp;gcd=<span style="color:#3ecf8e;">13r3r3r3l5</span></div>
        </div>
        <div>
          <div class="eyebrow" style="margin-bottom:8px;">LIVE DEPLOY DRIFT DIFF</div>
          <div style="background:#080a0f;border:1px solid var(--border);border-radius:11px;padding:12px;font-family:var(--font-mono);font-size:12px;line-height:1.75;">
            <div style="color:#ff8a8a;background:rgba(255,92,92,0.10);padding:2px 8px;border-radius:6px;margin-bottom:4px;">- &lt;meta name="robots" content="noindex"&gt;</div>
            <div style="color:#ff8a8a;background:rgba(255,92,92,0.10);padding:2px 8px;border-radius:6px;margin-bottom:4px;">- GTM-TZ26LP8 missing from &lt;head&gt;</div>
            <div style="color:#6ee7b7;background:rgba(62,207,142,0.09);padding:2px 8px;border-radius:6px;margin-bottom:4px;">+ Meta Pixel 1904241839800487 PageView OK</div>
            <div style="color:#7dd3fc;padding:2px 8px;">→ Slack #marketing-ops alerted in 1.4s</div>
          </div>
        </div>\`,
      healthy: \`
        <div>
          <div class="eyebrow" style="margin-bottom:8px;">ALL SIGNALS HEALTHY (98/100)</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_storage</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">analytics_storage</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_user_data</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_personalization</div><div style="margin-top:4px;"><span class="pill pill-pass">GRANTED (r)</span></div></div>
          </div>
          <div class="mono dim" style="font-size:11.5px;padding:8px 10px;border-radius:8px;background:#080a0f;border:1px solid var(--border);">HTTP 200 · 184ms · 0 JS Errors · robots.txt clean</div>
        </div>
        <div>
          <div class="eyebrow" style="margin-bottom:8px;">VERIFIED TAG STREAM</div>
          <div style="background:#080a0f;border:1px solid var(--border);border-radius:11px;padding:12px;font-family:var(--font-mono);font-size:12px;line-height:1.75;">
            <div style="color:#6ee7b7;padding:2px 8px;">✓ GA4 G-SAAS9910 page_view verified</div>
            <div style="color:#6ee7b7;padding:2px 8px;">✓ Stripe.js v3 loaded cleanly</div>
            <div style="color:#6ee7b7;padding:2px 8px;">✓ og:image returned HTTP 200</div>
            <div style="color:#94a3b8;padding:2px 8px;">• Next scheduled check in 5h 42m</div>
          </div>
        </div>\`,
      consent: \`
        <div>
          <div class="eyebrow" style="margin-bottom:8px;">EU CMP STUCK IN G100</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_storage</div><div style="margin-top:4px;"><span class="pill pill-critical">DENIED (p)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">analytics_storage</div><div style="margin-top:4px;"><span class="pill pill-critical">DENIED (p)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_user_data</div><div style="margin-top:4px;"><span class="pill pill-critical">DENIED (p)</span></div></div>
            <div style="padding:10px 12px;border-radius:10px;background:#11131c;border:1px solid var(--border);"><div class="dim mono" style="font-size:11px;">ad_personalization</div><div style="margin-top:4px;"><span class="pill pill-critical">DENIED (p)</span></div></div>
          </div>
          <div class="mono dim" style="font-size:11.5px;padding:8px 10px;border-radius:8px;background:#080a0f;border:1px solid var(--border);">POST-ACCEPT: gcs=<span style="color:#ff8a8a;">G100</span> · gcd=<span style="color:#ff8a8a;">13p3p3p3p5</span></div>
        </div>
        <div>
          <div class="eyebrow" style="margin-bottom:8px;">CONSENT REGRESSION ALERT</div>
          <div style="background:#080a0f;border:1px solid var(--border);border-radius:11px;padding:12px;font-family:var(--font-mono);font-size:12px;line-height:1.75;">
            <div style="color:#fbc66c;background:rgba(245,166,35,0.10);padding:2px 8px;border-radius:6px;margin-bottom:4px;">! Cookiebot banner accepted but gtag update missing</div>
            <div style="color:#ff8a8a;background:rgba(255,92,92,0.10);padding:2px 8px;border-radius:6px;margin-bottom:4px;">- Google Ads conversions silently dropped</div>
            <div style="color:#7dd3fc;padding:2px 8px;">→ Discord webhook delivered (HTTP 204)</div>
          </div>
        </div>\`
    };

    const previewPane = document.getElementById('heroPreviewPane');
    document.querySelectorAll('.rail-item').forEach(item => {
      item.addEventListener('click', () => {
        document.querySelectorAll('.rail-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
        const key = item.dataset.demo;
        if (demoViews[key]) previewPane.innerHTML = demoViews[key];
      });
    });

    document.getElementById('copyMcpBtn')?.addEventListener('click', async (e) => {
      const text = document.getElementById('mcpSnippet')?.textContent || '';
      try {
        await navigator.clipboard.writeText(text.trim());
        e.target.textContent = 'Copied to Clipboard ✓';
        setTimeout(() => { e.target.textContent = 'Copy MCP Config'; }, 1800);
      } catch {
        e.target.textContent = 'Select & Copy Code';
      }
    });

    const wlForm = document.getElementById('waitlistForm');
    const wlStatus = document.getElementById('waitlistStatus');
    wlForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('waitlistEmail').value.trim();
      const wlBtn = document.getElementById('waitlistBtn');
      wlBtn.disabled = true;
      wlStatus.className = 'status-banner show loading';
      wlStatus.textContent = 'Adding you to the early-access list...';
      try {
        const res = await fetch('/api/waitlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, source: 'landing' })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not save email');
        wlStatus.className = 'status-banner show ok';
        wlStatus.textContent = 'You are on the list! We will email you when new features & Pro early access drop.';
        document.getElementById('waitlistEmail').value = '';
      } catch (err) {
        wlStatus.className = 'status-banner show error';
        wlStatus.textContent = err.message;
      } finally {
        wlBtn.disabled = false;
      }
    });
  </script>`;

  return renderLayout({
    title: 'TagDrift — Free Tracking Pixel, Consent Mode v2 & SEO Drift Monitor',
    description:
      'Free automated scanner and drift monitor for GA4, Meta Pixel, Google Consent Mode v2 (gcd/gcs), and accidental noindex leaks. No login or credit card required.',
    canonicalPath: '/',
    appUrl: params.appUrl,
    activeNav: 'home',
    currentUser: params.currentUser,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'TagDrift',
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Web',
      offers: { '@type': 'Offer', name: 'Free Open Access', price: '0', priceCurrency: 'USD' },
    },
    body,
    extraScripts,
  });
}

export function renderReportPage(
  report: AuditReport,
  appUrl: string,
  currentUser?: AuthUser | null,
  baselineDiff?: { baselineId: string; changes: DriftChange[] } | null
): string {
  const color = scoreColor(report.score);
  const circumference = 2 * Math.PI * 44;
  const dashOffset = circumference - (report.score / 100) * circumference;
  const plainSummary = buildPlainEnglishSummary(report);

  const issuesHtml = report.issues
    .map(
      (issue) => `
      <div class="card" style="padding:18px 20px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
          ${severityPill(issue.severity)}
          <span class="pill">${escapeHtml(issue.category.toUpperCase())}</span>
          <strong style="font-size:0.98rem;">${escapeHtml(issue.title)}</strong>
        </div>
        <p class="muted" style="margin:0 0 10px;font-size:14px;">${escapeHtml(issue.description)}</p>
        ${issue.evidence ? `<div class="mono" style="font-size:12px;color:#93c5fd;background:#080a0f;border:1px solid var(--border);border-radius:8px;padding:7px 10px;margin-bottom:10px;word-break:break-word;">Evidence: ${escapeHtml(issue.evidence)}</div>` : ''}
        <div style="font-size:13.5px;color:#a7f3d0;"><strong>How to fix:</strong> ${escapeHtml(issue.fix)}</div>
      </div>`
    )
    .join('');

  const showPreConsentBadge = report.cmpDetected.length > 0;
  const tagsRows = report.tags.length
    ? report.tags
        .map(
          (t) => `<tr>
            <td><strong>${escapeHtml(t.vendor)}</strong>${showPreConsentBadge && t.firedBeforeConsent ? ' <span class="pill pill-critical">PRE-CONSENT</span>' : ''}</td>
            <td><span class="pill">${escapeHtml(t.category)}</span></td>
            <td class="mono" style="font-size:12.5px;word-break:break-word;">${t.ids.length ? escapeHtml(t.ids.join(', ')) : '<span class="dim">—</span>'}</td>
            <td class="mono" style="font-size:12px;">${escapeHtml(t.detectedVia.join(', '))}</td>
            <td class="mono" style="font-size:12px;">${t.events.length ? escapeHtml(t.events.join(', ')) : '<span class="dim">—</span>'}</td>
          </tr>`
        )
        .join('')
    : `<tr><td colspan="5" class="muted">No standard analytics, ad pixel, or CMP tags detected during this scan.</td></tr>`;

  const decoded = report.consentMode.decoded;
  const consentSection = decoded
    ? `<div class="card" style="margin-bottom:18px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
          <div>
            <div class="eyebrow" style="margin-bottom:6px;">GOOGLE CONSENT MODE V2 (EU/UK AD TRACKING COMPLIANCE)</div>
            <h2 style="margin:0;font-size:1.25rem;letter-spacing:-0.02em;">${escapeHtml(decoded.headline)}</h2>
            <p class="muted" style="margin:4px 0 0;font-size:13.5px;">${escapeHtml(decoded.explanation)}</p>
          </div>
          <a href="/tools/gcd-decoder?input=${encodeURIComponent(decoded.rawGcd ?? decoded.rawGcs ?? '')}" class="btn btn-secondary btn-sm no-print">Open in GCD Decoder →</a>
        </div>
        <div class="grid-4" style="margin-bottom:14px;">
          ${(['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization'] as const)
            .map((key) => {
              const sig = decoded[key];
              const badgeCls =
                sig.effectiveState === 'granted'
                  ? 'pill-pass'
                  : sig.effectiveState === 'denied'
                    ? 'pill-warning'
                    : 'pill-info';
              return `<div style="background:#080a0f;border:1px solid var(--border);border-radius:12px;padding:13px;">
                <div class="mono" style="font-size:11.5px;color:var(--text-muted);">${key}</div>
                <div style="margin:8px 0;"><span class="pill ${badgeCls}">${escapeHtml(sig.effectiveState.toUpperCase())} (${escapeHtml(sig.code)})</span></div>
                <div class="dim" style="font-size:11.5px;line-height:1.45;">${escapeHtml(sig.summary)}</div>
              </div>`;
            })
            .join('')}
        </div>
        <div class="dim mono" style="font-size:12px;padding:9px 12px;border-radius:9px;background:#080a0f;border:1px solid var(--border);word-break:break-word;">
          Raw GA4 signals — gcd: ${escapeHtml(report.consentMode.gcdValues.join(', ') || 'none')} · gcs: ${escapeHtml(report.consentMode.gcsValues.join(', ') || 'none')} · Cookie Banner Accept Tested: ${report.consentMode.acceptButtonClicked ? 'Yes' : 'No'}
        </div>
      </div>`
    : `<div class="card" style="margin-bottom:18px;">
        <div class="eyebrow" style="margin-bottom:6px;">GOOGLE CONSENT MODE V2</div>
        <h2 style="margin:0 0 6px;font-size:1.15rem;">No live GA4 consent signal observed</h2>
        <p class="muted" style="margin:0;font-size:13.5px;">
          Google Consent Mode v2 tells Google Ads whether visitors accepted cookies. No GA4 <code>gcd</code>/<code>gcs</code> signal was captured on initial load.
          ${report.scanMode === 'fast' ? 'Try a <strong>Chromium Deep Scan</strong> to inspect live browser requests.' : 'GA4 may not be installed or may wait for user consent first.'}
        </p>
      </div>`;

  const body = `
    <div class="container" style="padding-top:28px;">
      <div class="card" style="margin-bottom:16px;background:radial-gradient(circle at 10% 10%, ${color}18, transparent 48%), linear-gradient(180deg, rgba(20,22,32,0.92), rgba(12,13,20,0.96));">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:22px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:22px;flex-wrap:wrap;">
            <svg width="108" height="108" viewBox="0 0 112 112" aria-label="Revenue Health Score" style="filter:drop-shadow(0 0 16px ${color}33);flex-shrink:0;">
              <circle cx="56" cy="56" r="44" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="9" />
              <circle cx="56" cy="56" r="44" fill="none" stroke="${color}" stroke-width="9"
                stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"
                stroke-linecap="round" transform="rotate(-90 56 56)" />
              <text x="56" y="53" text-anchor="middle" fill="${color}" font-size="25" font-weight="700" font-family="Inter,sans-serif">${report.score}</text>
              <text x="56" y="72" text-anchor="middle" fill="#8a8f98" font-size="11.5" font-weight="600" font-family="JetBrains Mono,monospace">GRADE ${escapeHtml(report.grade)}</text>
            </svg>
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                <span class="pill pill-indigo">${escapeHtml(report.scanMode.toUpperCase())} SCAN</span>
                <span class="pill">HTTP ${escapeHtml(report.httpStatus ?? 'ERR')}</span>
                <span class="pill">${report.durationMs}ms</span>
                ${report.scanRegion ? `<span class="pill" title="Geo-targeted EU cookie banners may differ by scan region">Region: ${escapeHtml(report.scanRegion)}</span>` : ''}
                ${report.cmpDetected.length ? `<span class="pill pill-info">Cookie Banner: ${escapeHtml(report.cmpDetected.join(', '))}</span>` : ''}
              </div>
              <h1 style="margin:0;font-size:1.65rem;letter-spacing:-0.025em;word-break:break-word;">${escapeHtml(report.hostname)}</h1>
              <div class="dim mono" style="font-size:12px;margin-top:4px;word-break:break-all;">${escapeHtml(report.finalUrl)}</div>
              <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">
                <span class="pill pill-critical">${report.summary.critical} Critical</span>
                <span class="pill pill-warning">${report.summary.warning} Warning</span>
                <span class="pill pill-pass">${report.summary.pass} Passed</span>
              </div>
            </div>
          </div>

          <div class="no-print" style="display:flex;flex-direction:column;gap:8px;min-width:230px;flex:0 1 260px;">
            <input id="quickAlertEmail" type="email" class="input" value="${escapeHtml(currentUser?.email ?? '')}" title="${escapeHtml(currentUser?.email ?? '')}" placeholder="Alert email (optional)" style="padding:8px 11px;font-size:13px;text-overflow:ellipsis;" />
            <button id="monitorThisBtn" type="button" class="btn btn-primary">Monitor Free Automatically →</button>
            <div style="display:flex;gap:8px;">
              <button id="copyShareBtn" type="button" class="btn btn-secondary btn-sm" style="flex:1;">Copy Link</button>
              <button id="rescanBtn" type="button" class="btn btn-secondary btn-sm" style="flex:1;">Re-scan Now</button>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.print()">Print / Save PDF Report</button>
            <a href="/" class="btn btn-secondary btn-sm">Scan Another URL</a>
          </div>
        </div>
        <div id="monitorQuickStatus" class="status-banner"></div>
      </div>

      ${
        baselineDiff && baselineDiff.changes.length > 0
          ? `<div class="card" style="margin-bottom:16px;padding:18px 20px;border-color:var(--red-border);background:rgba(255,92,92,0.07);">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
                <span class="pill pill-critical">LIVE DRIFT DIFF VS BASELINE (${baselineDiff.changes.length} CHANGE${baselineDiff.changes.length === 1 ? '' : 'S'})</span>
                <a href="/report/${escapeHtml(baselineDiff.baselineId)}" class="btn btn-secondary btn-sm no-print">View Baseline Snapshot →</a>
              </div>
              <ul style="margin:0;padding-left:18px;font-size:13.5px;display:grid;gap:6px;">
                ${baselineDiff.changes
                  .map(
                    (c) => `<li><strong>${escapeHtml(c.title)}</strong>: <span class="mono dim">${escapeHtml(c.previousValue)}</span> → <span class="mono" style="color:#ff8a8a;">${escapeHtml(c.currentValue)}</span></li>`
                  )
                  .join('')}
              </ul>
            </div>`
          : ''
      }

      <!-- Plain-English Summary for Non-Technical Store / Site Owners -->
      <div class="card" style="margin-bottom:20px;padding:16px 20px;border-color:rgba(99,102,241,0.28);background:rgba(99,102,241,0.06);">
        <div class="eyebrow" style="margin-bottom:6px;color:#c7d2fe;">PLAIN-ENGLISH TAKEAWAY</div>
        <p style="margin:0;font-size:14.5px;color:#e2e8f0;line-height:1.58;">${escapeHtml(plainSummary)}</p>
      </div>

      <div class="eyebrow">AUDIT FINDINGS (${report.issues.length})</div>
      ${issuesHtml}

      ${consentSection}

      <div class="card" style="margin-bottom:18px;">
        <div class="eyebrow" style="margin-bottom:8px;">TAG &amp; PIXEL INVENTORY</div>
        <h2 style="margin:0 0 14px;font-size:1.2rem;">Detected Marketing Tags, Pixels &amp; Cookie Banners</h2>
          <div class="table-wrap">
            <table style="min-width:560px;">
              <thead>
                <tr><th>Vendor</th><th>Category</th><th>Container / Pixel IDs</th><th>Detected Via</th><th>Events</th></tr>
              </thead>
              <tbody>${tagsRows}</tbody>
            </table>
          </div>
      </div>

      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <div class="eyebrow" style="margin-bottom:8px;">SEO &amp; INDEXABILITY</div>
          <h2 style="margin:0 0 12px;font-size:1.15rem;">Search &amp; Social Preview Health</h2>
          <table class="kv-table">
            <tbody>
              <tr><th>robots.txt Root</th><td>${report.robots.blocksGooglebot ? '<span class="pill pill-critical">BLOCKED (Disallow: /)</span>' : '<span class="pill pill-pass">Allowed</span>'}</td></tr>
              <tr><th>Meta / X-Robots</th><td>${report.robots.isNoindex ? '<span class="pill pill-critical">NOINDEX ACTIVE</span>' : `<span class="pill pill-pass">Indexable</span> <span class="dim mono" style="font-size:12px;">${escapeHtml(report.robots.metaRobots ?? 'default')}</span>`}</td></tr>
              <tr><th>Title (${report.seo.titleLength})</th><td>${escapeHtml(report.seo.title ?? '(missing)')}</td></tr>
              <tr><th>Canonical</th><td class="mono" style="font-size:12px;">${escapeHtml(report.seo.canonical ?? '(none)')}</td></tr>
              <tr><th>OG Image</th><td class="mono" style="font-size:12px;">${report.seo.ogImage ? `${escapeHtml(report.seo.ogImage)} (HTTP ${escapeHtml(report.seo.ogImageStatus ?? '?')})` : '(none)'}</td></tr>
              <tr><th>JSON-LD Schema</th><td class="mono" style="font-size:12px;">${report.seo.structuredDataTypes.length ? escapeHtml(report.seo.structuredDataTypes.join(', ')) : '(none)'}</td></tr>
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="eyebrow" style="margin-bottom:8px;">RUNTIME TELEMETRY</div>
          <h2 style="margin:0 0 12px;font-size:1.15rem;">Browser Console &amp; Security</h2>
          <table class="kv-table">
            <tbody>
              <tr><th>HTTPS / HSTS</th><td>${report.httpsEnabled ? '<span class="pill pill-pass">HTTPS</span>' : '<span class="pill pill-critical">HTTP ONLY</span>'} ${report.securityHeaders.hsts ? '<span class="pill pill-pass">HSTS</span>' : '<span class="pill" title="Strict-Transport-Security forces browsers to always use HTTPS">No HSTS</span>'}</td></tr>
              <tr><th>Total Requests</th><td class="mono">${report.runtime.totalRequests}</td></tr>
              <tr><th>Uncaught JS Errors</th><td>${report.runtime.pageErrors.length ? `<span class="pill pill-warning">${report.runtime.pageErrors.length}</span>` : '<span class="pill pill-pass">0</span>'}</td></tr>
              <tr><th>Console Errors</th><td>${report.runtime.consoleErrors.length}</td></tr>
              <tr><th>Failed 4xx/5xx Assets</th><td>${report.runtime.failedRequests.length ? `<span class="pill pill-warning">${report.runtime.failedRequests.length}</span>` : '<span class="pill pill-pass">0</span>'}</td></tr>
            </tbody>
          </table>
          ${
            report.runtime.pageErrors.length || report.runtime.failedRequests.length
              ? `<div style="margin-top:12px;"><pre>${escapeHtml(
                  [
                    ...report.runtime.pageErrors.map((e) => `[JS Error] ${e}`),
                    ...report.runtime.failedRequests
                      .slice(0, 8)
                      .map((r) => `[${r.status ?? 'ERR'} ${r.resourceType}] ${r.url}`),
                  ].join('\n')
                )}</pre></div>`
              : ''
          }
        </div>
      </div>
      <div class="dim" style="font-size:12px;margin-top:14px;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:rgba(255,255,255,0.015);">
        <strong>Disclaimer:</strong> This report is an unlisted technical snapshot (<code>noindex</code>) generated from publicly accessible page responses. It is for informational engineering diagnostics only and does not constitute legal, privacy, or GDPR/DMA compliance advice.
      </div>
    </div>
  `;

  const extraScripts = `<script>
    const copyBtn = document.getElementById('copyShareBtn');
    copyBtn?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        copyBtn.textContent = 'Link Copied ✓';
        setTimeout(() => { copyBtn.textContent = 'Copy Link'; }, 2000);
      } catch {
        window.prompt('Copy this shareable report URL:', window.location.href);
      }
    });

    const rescanBtn = document.getElementById('rescanBtn');
    rescanBtn?.addEventListener('click', async () => {
      rescanBtn.disabled = true;
      rescanBtn.textContent = 'Scanning...';
      mStatus.className = 'status-banner show loading';
      mStatus.textContent = 'Running a fresh scan of ' + ${JSON.stringify(report.hostname)} + '...';
      try {
        const res = await fetch('/api/audit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: ${JSON.stringify(report.url)}, mode: ${JSON.stringify(report.scanMode)} })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Re-scan failed');
        window.location.href = '/report/' + encodeURIComponent(data.report.id) + '?baseline=' + encodeURIComponent(${JSON.stringify(report.id)});
      } catch (err) {
        mStatus.className = 'status-banner show error';
        mStatus.textContent = err.message;
        rescanBtn.disabled = false;
        rescanBtn.textContent = 'Re-scan Now';
      }
    });

    const mBtn = document.getElementById('monitorThisBtn');
    const mStatus = document.getElementById('monitorQuickStatus');
    mBtn?.addEventListener('click', async () => {
      mBtn.disabled = true;
      mStatus.className = 'status-banner show loading';
      mStatus.textContent = 'Creating private recurring monitor baselined on this audit...';
      try {
        const emailVal = document.getElementById('quickAlertEmail')?.value?.trim() || null;
        const res = await fetch('/api/monitors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: ${JSON.stringify(report.hostname)},
            url: ${JSON.stringify(report.url)},
            intervalMinutes: 1440,
            scanMode: ${JSON.stringify(report.scanMode)},
            emailTarget: emailVal,
            baselineAuditId: ${JSON.stringify(report.id)}
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not create monitor');
        mStatus.className = 'status-banner show ok';
        mStatus.innerHTML = 'Private monitor created' + (emailVal ? ' with email alerts to <strong>' + tdEsc(emailVal) + '</strong>' : '') + '! <a href="/dashboard">Manage alerts in your Dashboard →</a>';
      } catch (err) {
        mStatus.className = 'status-banner show error';
        mStatus.textContent = err.message;
        mBtn.disabled = false;
      }
    });
  </script>`;

  return renderLayout({
    title: `Audit Report: ${report.hostname} (${report.score}/100) — TagDrift`,
    description: `Live TagDrift audit for ${report.hostname}: Health Score ${report.score}/100 (Grade ${report.grade}), ${report.tags.length} tags detected, ${report.summary.critical} critical issues.`,
    canonicalPath: `/report/${report.id}`,
    appUrl,
    currentUser,
    noIndex: true,
    body,
    extraScripts,
  });
}

export function renderGcdDecoderPage(appUrl: string, initialInput = '', currentUser?: AuthUser | null): string {
  const body = `
    <div class="container" style="padding-top:36px;">
      <div style="max-width:900px;margin:0 auto;">
        <div class="eyebrow"><span class="eyebrow-dot"></span>FREE DEVELOPER &amp; AD-OPS UTILITY</div>
        <h1 class="two-tone-h2" style="font-size:clamp(1.75rem,3.4vw,2.55rem);margin-bottom:10px;">
          Google Consent Mode v2 Decoder. <span>Decode <code>gcd</code> &amp; <code>gcs</code> instantly.</span>
        </h1>
        <p class="muted" style="margin:0 0 22px;font-size:15px;">
          Paste any GA4 <code>/g/collect</code> request URL, a Consent Mode v2 <code>gcd</code> string (including 12-char strings like <code>13l3l3l3l5l1</code> or <code>13r3r3r3r5</code>), or a legacy <code>gcs</code> code (<code>G100</code>–<code>G111</code>, <code>G1--</code>).
        </p>

        <div class="card" style="margin-bottom:20px;">
          <label class="label" for="gcdInput">Paste <code>gcd</code>, <code>gcs</code>, or full GA4 <code>/g/collect</code> URL</label>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <input id="gcdInput" type="text" class="input mono" style="flex:1 1 300px;" value="${escapeHtml(initialInput)}" placeholder="e.g. 13r3r3r3r5 or full /g/collect URL" />
            <button id="decodeBtn" type="button" class="btn btn-primary">Decode Signal</button>
          </div>
          <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <span class="dim" style="font-size:12px;">Examples:</span>
            <button type="button" class="btn btn-secondary btn-sm gcd-preset" data-val="13r3r3r3r5">Healthy GDPR Accept (13r3r3r3r5)</button>
            <button type="button" class="btn btn-secondary btn-sm gcd-preset" data-val="13p3p3p3p5">Denied / Stuck (13p3p3p3p5)</button>
            <button type="button" class="btn btn-secondary btn-sm gcd-preset" data-val="13l3l3l3l5l1">Extended Unconfigured (13l3l3l3l5l1)</button>
            <button type="button" class="btn btn-secondary btn-sm gcd-preset" data-val="13r3r3l3l5">Missing v2 Signals (13r3r3l3l5)</button>
            <button type="button" class="btn btn-secondary btn-sm gcd-preset" data-val="G100">Legacy G100</button>
          </div>
        </div>

        <div id="gcdOutput"></div>

        <!-- Beginner 3-Step Chrome DevTools Guide -->
        <div class="card" style="margin-top:22px;">
          <div class="eyebrow" style="margin-bottom:8px;">NEW TO THIS? 15-SECOND GUIDE</div>
          <h2 style="margin:0 0 12px;font-size:1.15rem;">How to find your website's <code>gcd</code> string in Chrome</h2>
          <div class="grid-3">
            <div style="padding:13px;border-radius:11px;background:#080a0f;border:1px solid var(--border);">
              <span class="pill pill-indigo">STEP 1</span>
              <p class="muted" style="margin:8px 0 0;font-size:13px;">Open your website in Chrome, right-click anywhere, click <strong>Inspect</strong>, and open the <strong>Network</strong> tab.</p>
            </div>
            <div style="padding:13px;border-radius:11px;background:#080a0f;border:1px solid var(--border);">
              <span class="pill pill-indigo">STEP 2</span>
              <p class="muted" style="margin:8px 0 0;font-size:13px;">Type <code>collect?v=2</code> in the Network filter box, then reload the page (or click "Accept All" on your cookie banner).</p>
            </div>
            <div style="padding:13px;border-radius:11px;background:#080a0f;border:1px solid var(--border);">
              <span class="pill pill-indigo">STEP 3</span>
              <p class="muted" style="margin:8px 0 0;font-size:13px;">Click a request, copy the <code>gcd</code> value (or the full request URL), and paste it above—or just <a href="/">scan your URL automatically</a>.</p>
            </div>
          </div>
        </div>

        <div class="card" style="margin-top:20px;">
          <div class="eyebrow" style="margin-bottom:8px;">REFERENCE TABLE</div>
          <h2 style="margin:0 0 10px;font-size:1.18rem;">Google Consent Mode v2 <code>gcd</code> Character Matrix</h2>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Code</th><th>Default State</th><th>Update State</th><th>Real-World Meaning</th></tr></thead>
              <tbody>
                <tr><td class="mono"><strong>l</strong></td><td>Not set</td><td>None</td><td>Consent Mode v2 not configured for this signal</td></tr>
                <tr><td class="mono"><strong>m</strong></td><td>Not set</td><td>Denied</td><td>No default, updated to denied</td></tr>
                <tr><td class="mono"><strong>n</strong></td><td>Not set</td><td>Granted</td><td>No default, updated to granted</td></tr>
                <tr><td class="mono"><strong>p</strong></td><td>Denied</td><td>None</td><td>Pre-consent denied (alert if stuck on <code>p</code> after Accept)</td></tr>
                <tr><td class="mono"><strong>q</strong></td><td>Denied</td><td>Denied</td><td>User explicitly clicked Reject All</td></tr>
                <tr><td class="mono"><strong>r</strong></td><td>Denied</td><td>Granted</td><td><strong style="color:var(--emerald);">Ideal EU/GDPR state</strong> after clicking Accept All</td></tr>
                <tr><td class="mono"><strong>t</strong></td><td>Granted</td><td>None</td><td>Default granted without consent update</td></tr>
                <tr><td class="mono"><strong>u</strong></td><td>Granted</td><td>Denied</td><td>Default granted, later revoked to denied</td></tr>
                <tr><td class="mono"><strong>v</strong></td><td>Granted</td><td>Granted</td><td>Default granted and confirmed granted</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  const extraScripts = `<script>
    const input = document.getElementById('gcdInput');
    const out = document.getElementById('gcdOutput');

    async function runDecode() {
      const val = input.value.trim();
      if (!val) { out.innerHTML = ''; return; }
      const res = await fetch('/api/tools/gcd-decode?input=' + encodeURIComponent(val));
      const d = await res.json();

      if (!d.isValid) {
        out.innerHTML = \`
          <div class="card" style="border-color:var(--red-border);background:rgba(255,92,92,0.06);">
            <span class="pill pill-critical">UNRECOGNIZED INPUT</span>
            <h2 style="margin:10px 0 6px;font-size:1.2rem;">Could not find a valid <code>gcd</code> or <code>gcs</code> parameter</h2>
            <p class="muted" style="margin:0 0 12px;font-size:14px;">\${tdEsc(d.explanation)}</p>
            <div style="font-size:13px;color:#cbd5e1;">Try clicking one of the <strong>Examples</strong> above, or <a href="/">paste your website URL on the homepage</a> to extract it automatically.</div>
          </div>\`;
        return;
      }

      const pillFor = (s) => s === 'granted' ? 'pill-pass' : s === 'denied' ? 'pill-warning' : 'pill-info';
      const verdictCls = d.verdict === 'healthy_granted' ? 'pill-pass' : 'pill-warning';
      const signals = [
        ['ad_storage', d.ad_storage],
        ['analytics_storage', d.analytics_storage],
        ['ad_user_data', d.ad_user_data],
        ['ad_personalization', d.ad_personalization]
      ];
      out.innerHTML = \`
        <div class="card">
          <div style="margin-bottom:16px;">
            <span class="pill \${verdictCls}">\${tdEsc(String(d.verdict).toUpperCase())}</span>
            <h2 style="margin:10px 0 4px;font-size:1.3rem;">\${tdEsc(d.headline)}</h2>
            <p class="muted" style="margin:0;font-size:14px;">\${tdEsc(d.explanation)}</p>
          </div>
          <div class="grid-4" style="margin-bottom:14px;">
            \${signals.map(([name, s]) => \`
              <div style="background:#080a0f;border:1px solid var(--border);border-radius:12px;padding:13px;">
                <div class="mono" style="font-size:11.5px;color:var(--text-muted);">\${tdEsc(name)}</div>
                <div style="margin:8px 0;"><span class="pill \${pillFor(s.effectiveState)}">\${tdEsc(String(s.effectiveState).toUpperCase())} (\${tdEsc(s.code)})</span></div>
                <div class="dim" style="font-size:11.5px;">Default: <strong>\${tdEsc(s.defaultState)}</strong> · Update: <strong>\${tdEsc(s.updateState)}</strong></div>
              </div>\`).join('')}
          </div>
          \${d.warnings.length ? '<div style="background:var(--amber-dim);border:1px solid var(--amber-border);border-radius:11px;padding:12px 14px;font-size:13px;color:#fde68a;"><strong>Warnings:</strong><ul style="margin:6px 0 0;padding-left:18px;">' + d.warnings.map(w => '<li>' + tdEsc(w) + '</li>').join('') + '</ul></div>' : ''}
          <div style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <span class="dim mono" style="font-size:12px;">\${tdEsc(d.regionHint || '')}</span>
            <a href="/" class="btn btn-primary btn-sm">Audit a live site automatically →</a>
          </div>
        </div>\`;
    }

    document.getElementById('decodeBtn').addEventListener('click', runDecode);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') runDecode(); });
    document.querySelectorAll('.gcd-preset').forEach(b => {
      b.addEventListener('click', () => { input.value = b.dataset.val; runDecode(); });
    });
    if (input.value.trim()) runDecode();
  </script>`;

  return renderLayout({
    title: 'Free Google Consent Mode v2 (gcd & gcs) Decoder — TagDrift',
    description:
      'Instantly decode Google Analytics 4 gcd (13p3p3p3p5, 13r3r3r3r5, 13l3l3l3l5l1) and gcs (G100–G111) Consent Mode v2 parameters to catch broken CMP setups.',
    canonicalPath: '/tools/gcd-decoder',
    appUrl,
    activeNav: 'gcd',
    currentUser,
    body,
    extraScripts,
  });
}

export function renderRobotsCheckerPage(appUrl: string, currentUser?: AuthUser | null): string {
  const body = `
    <div class="container" style="padding-top:36px;">
      <div style="max-width:900px;margin:0 auto;">
        <div class="eyebrow"><span class="eyebrow-dot"></span>FREE EMERGENCY SEO UTILITY</div>
        <h1 class="two-tone-h2" style="font-size:clamp(1.75rem,3.4vw,2.55rem);margin-bottom:10px;">
          <code>robots.txt</code> &amp; <code>noindex</code> Checker. <span>Verify crawlability in 1 second.</span>
        </h1>
        <p class="muted" style="margin:0 0 22px;font-size:15px;">
          Check instantly whether any production URL is accidentally blocking Googlebot via <code>/robots.txt</code>, <code>&lt;meta name="robots"&gt;</code>, or <code>X-Robots-Tag</code> HTTP response headers.
        </p>

        <form id="robotsForm" class="card" style="margin-bottom:20px;">
          <label class="label" for="robotsUrlInput">Production URL to verify</label>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <input id="robotsUrlInput" class="input" style="flex:1 1 280px;" placeholder="e.g. shopify.com or https://yoursite.com" required />
            <button id="robotsBtn" type="submit" class="btn btn-primary">Check Indexability →</button>
          </div>
          <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <span class="dim" style="font-size:12px;">Try sample:</span>
            <button type="button" class="btn btn-secondary btn-sm robots-preset" data-val="shopify.com">shopify.com</button>
            <button type="button" class="btn btn-secondary btn-sm robots-preset" data-val="stripe.com">stripe.com</button>
            <button type="button" class="btn btn-secondary btn-sm robots-preset" data-val="linear.app">linear.app</button>
          </div>
        </form>

        <div id="robotsOutput"></div>

        <div class="grid-3" style="margin-top:22px;">
          <div class="card" style="padding:16px 18px;">
            <div class="eyebrow" style="margin-bottom:6px;">CHECK 1</div>
            <strong style="font-size:14.5px;"><code>/robots.txt</code> Root Rules</strong>
            <p class="muted" style="margin:6px 0 0;font-size:13px;">Catches staging <code>Disallow: /</code> rules that accidentally block Googlebot from crawling your entire domain.</p>
          </div>
          <div class="card" style="padding:16px 18px;">
            <div class="eyebrow" style="margin-bottom:6px;">CHECK 2</div>
            <strong style="font-size:14.5px;"><code>&lt;meta name="robots"&gt;</code></strong>
            <p class="muted" style="margin:6px 0 0;font-size:13px;">Detects WordPress/Webflow/Next.js <code>noindex</code> tags left turned on after launching a redesign.</p>
          </div>
          <div class="card" style="padding:16px 18px;">
            <div class="eyebrow" style="margin-bottom:6px;">CHECK 3</div>
            <strong style="font-size:14.5px;"><code>X-Robots-Tag</code> Header</strong>
            <p class="muted" style="margin:6px 0 0;font-size:13px;">Catches invisible server/CDN headers (Vercel, Cloudflare, Nginx) that silently hide pages from Google.</p>
          </div>
        </div>
      </div>
    </div>
  `;

  const extraScripts = `<script>
    const rForm = document.getElementById('robotsForm');
    const rInput = document.getElementById('robotsUrlInput');
    const rBtn = document.getElementById('robotsBtn');
    const rOut = document.getElementById('robotsOutput');

    document.querySelectorAll('.robots-preset').forEach(b => {
      b.addEventListener('click', () => {
        rInput.value = b.dataset.val;
        rForm.requestSubmit();
      });
    });

    rForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const target = rInput.value.trim();
      rBtn.disabled = true;
      rBtn.textContent = 'Checking...';
      rOut.innerHTML = '<div class="card muted">Fetching page headers, HTML meta robots, and /robots.txt...</div>';
      try {
        const res = await fetch('/api/tools/robots-check?url=' + encodeURIComponent(target));
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Check failed');
        const blocked = data.blocksGooglebot || data.isNoindex;
        rOut.innerHTML = \`
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
              <span class="pill \${blocked ? 'pill-critical' : 'pill-pass'}">\${blocked ? 'CRITICAL: INDEXING BLOCKED' : 'PASS: INDEXABLE BY GOOGLEBOT'}</span>
              <button type="button" id="runFullFromRobots" class="btn btn-primary btn-sm">Run Full Tag &amp; Consent Audit →</button>
            </div>
            <div id="robotsFullErr" class="status-banner" style="margin-top:0;margin-bottom:12px;"></div>
            <table class="kv-table">
              <tbody>
                <tr><th>robots.txt URL</th><td class="mono">\${tdEsc(data.robotsUrl)} (HTTP \${tdEsc(data.statusCode ?? 'ERR')})</td></tr>
                <tr><th>Blocks Googlebot at /</th><td>\${data.blocksGooglebot ? '<span class="pill pill-critical">YES</span>' : '<span class="pill pill-pass">No</span>'}</td></tr>
                <tr><th>&lt;meta name="robots"&gt;</th><td class="mono">\${tdEsc(data.metaRobots || '(none)')}</td></tr>
                <tr><th>X-Robots-Tag Header</th><td class="mono">\${tdEsc(data.xRobotsTag || '(none)')}</td></tr>
                <tr><th>Sitemaps Listed</th><td class="mono">\${data.sitemaps.length ? data.sitemaps.map(s => tdEsc(s)).join('<br/>') : '(none)'}</td></tr>
              </tbody>
            </table>
            \${data.rawSnippet ? '<h3 style="font-size:12px;margin:18px 0 8px;color:var(--text-muted);text-transform:uppercase;font-family:var(--font-mono);">robots.txt Preview</h3><pre>' + tdEsc(data.rawSnippet) + '</pre>' : ''}
          </div>\`;

        document.getElementById('runFullFromRobots')?.addEventListener('click', async (ev) => {
          ev.target.disabled = true;
          ev.target.textContent = 'Running full scan...';
          const errBox = document.getElementById('robotsFullErr');
          try {
            const auditRes = await fetch('/api/audit', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ url: target, mode: 'browser' })
            });
            const auditData = await auditRes.json();
            if (auditRes.ok && auditData.report) {
              window.location.href = '/report/' + encodeURIComponent(auditData.report.id);
              return;
            }
            throw new Error(auditData.error || 'Full audit failed');
          } catch (auditErr) {
            errBox.className = 'status-banner show error';
            errBox.textContent = auditErr.message;
            ev.target.disabled = false;
            ev.target.textContent = 'Run Full Tag & Consent Audit →';
          }
        });
      } catch (err) {
        rOut.innerHTML = '<div class="card" style="border-color:var(--red-border);color:#fca5a5;">' + tdEsc(err.message) + '</div>';
      } finally {
        rBtn.disabled = false;
        rBtn.textContent = 'Check Indexability →';
      }
    });
  </script>`;

  return renderLayout({
    title: 'Free robots.txt & Accidental noindex Checker — TagDrift',
    description:
      'Check any website for accidental robots.txt Disallow: / blocks, meta robots noindex tags, and X-Robots-Tag HTTP headers in seconds.',
    canonicalPath: '/tools/robots-checker',
    appUrl,
    activeNav: 'robots',
    currentUser,
    body,
    extraScripts,
  });
}

export function renderDashboardPage(params: {
  appUrl: string;
  plan: WorkspacePlan;
  monitors: MonitorRecord[];
  driftEvents: DriftEventRecord[];
  stripeLive: boolean;
  currentUser?: AuthUser | null;
}): string {
  const monitorCards = params.monitors.length
    ? params.monitors
        .map(
          (m) => `
          <div class="monitor-card ${m.active ? '' : 'paused'}" data-monitor-card="${escapeHtml(m.id)}">
            <div class="monitor-top">
              <div style="min-width:0;flex:1 1 240px;">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                  <strong style="font-size:1rem;">${escapeHtml(m.name)}</strong>
                  <span class="pill ${m.active ? 'pill-pass' : 'pill-warning'}">${m.active ? 'ACTIVE' : 'PAUSED'}</span>
                  ${m.emailTarget ? `<span class="pill pill-info">EMAIL: ${escapeHtml(m.emailTarget)}</span>` : ''}
                  ${m.webhookUrl ? `<span class="pill pill-indigo">${escapeHtml(m.webhookType.toUpperCase())} ALERTS</span>` : ''}
                  ${!m.emailTarget && !m.webhookUrl ? `<span class="pill">No email or webhook set</span>` : ''}
                </div>
                <div class="dim mono" style="font-size:12px;word-break:break-all;">${escapeHtml(m.url)}</div>
                <div class="dim" style="font-size:12px;margin-top:6px;">
                  Runs every <strong>${m.intervalMinutes >= 60 ? `${Math.round(m.intervalMinutes / 60)}h` : `${m.intervalMinutes}m`}</strong> · ${escapeHtml(m.scanMode.toUpperCase())} scan
                  ${m.lastCheckedAt ? ` · Last checked: <span class="mono">${escapeHtml(new Date(m.lastCheckedAt).toLocaleString())}</span>` : ''}
                  ${m.active && m.nextCheckAt ? ` · Next: <span class="mono">${escapeHtml(new Date(m.nextCheckAt).toLocaleString())}</span>` : ''}
                  ${m.consecutiveFailures > 0 ? ` · <span style="color:#ff8a8a;">${m.consecutiveFailures} failed check(s)</span>` : ''}
                  ${m.lastAuditId ? ` · <a href="/report/${escapeHtml(m.lastAuditId)}">Latest report →</a>` : ''}
                </div>
              </div>
              <div style="text-align:right;flex-shrink:0;">
                ${
                  m.lastScore !== null
                    ? `<span class="pill" style="font-size:13px;padding:6px 12px;color:${scoreColor(m.lastScore)};border-color:${scoreColor(m.lastScore)}44;background:${scoreColor(m.lastScore)}14;">${m.lastScore}/100</span>`
                    : `<span class="pill">Pending scan</span>`
                }
              </div>
            </div>

            <div class="monitor-actions">
              <button type="button" class="btn btn-primary btn-sm mon-check" data-id="${escapeHtml(m.id)}">Check Now</button>
              <button type="button" class="btn btn-secondary btn-sm mon-edit-toggle" data-id="${escapeHtml(m.id)}">Edit Alerts</button>
              ${
                m.lastAuditId && m.lastAuditId !== m.baselineAuditId
                  ? `<button type="button" class="btn btn-secondary btn-sm mon-baseline" data-id="${escapeHtml(m.id)}" title="Accept latest scan as the new healthy baseline to stop repeat drift alerts">Accept as Baseline</button>`
                  : ''
              }
              <button type="button" class="btn btn-secondary btn-sm mon-toggle" data-id="${escapeHtml(m.id)}" data-active="${m.active ? '1' : '0'}">${m.active ? 'Pause' : 'Resume'}</button>
              <button type="button" class="btn btn-secondary btn-sm mon-sim" data-id="${escapeHtml(m.id)}">Simulate Drift</button>
              <span class="mon-del-group" data-id="${escapeHtml(m.id)}" style="display:inline-flex;gap:6px;align-items:center;">
                <button type="button" class="btn btn-danger btn-sm mon-del-arm" data-id="${escapeHtml(m.id)}">Delete</button>
                <button type="button" class="btn btn-danger btn-sm mon-del-confirm" data-id="${escapeHtml(m.id)}" style="display:none;background:#ef4444;color:#fff;border-color:#ef4444;">Confirm Delete?</button>
                <button type="button" class="btn btn-secondary btn-sm mon-del-cancel" data-id="${escapeHtml(m.id)}" style="display:none;">Cancel</button>
              </span>
            </div>

            <form class="edit-panel mon-edit-form" id="edit-${escapeHtml(m.id)}" data-id="${escapeHtml(m.id)}">
              <div class="eyebrow" style="margin-bottom:10px;">EMAIL, WEBHOOK &amp; SCHEDULE SETTINGS</div>
              <div class="status-banner edit-error" style="margin-top:0;margin-bottom:12px;"></div>
              <div class="grid-2" style="margin-bottom:10px;">
                <div>
                  <label class="label">Alert Email Address</label>
                  <input type="email" name="emailTarget" class="input" value="${escapeHtml(m.emailTarget ?? '')}" placeholder="you@company.com (leave blank to disable)" />
                </div>
                <div>
                  <label class="label">Check Frequency</label>
                  <select name="intervalMinutes" class="select">
                    <option value="60" ${m.intervalMinutes === 60 ? 'selected' : ''}>Every 1 hour</option>
                    <option value="360" ${m.intervalMinutes === 360 ? 'selected' : ''}>Every 6 hours</option>
                    <option value="1440" ${m.intervalMinutes === 1440 ? 'selected' : ''}>Daily (24 hours)</option>
                    <option value="10080" ${m.intervalMinutes === 10080 ? 'selected' : ''}>Weekly</option>
                  </select>
                </div>
              </div>
              <div class="grid-3" style="margin-bottom:12px;">
                <div style="grid-column:span 2;">
                  <label class="label">Slack / Discord / n8n Webhook URL <span class="dim">(optional)</span></label>
                  <input type="text" name="webhookUrl" class="input" value="${escapeHtml(m.webhookUrl ?? '')}" placeholder="https://hooks.slack.com/services/..." />
                </div>
                <div>
                  <label class="label">Webhook Type</label>
                  <select name="webhookType" class="select">
                    <option value="slack" ${m.webhookType === 'slack' ? 'selected' : ''}>Slack</option>
                    <option value="discord" ${m.webhookType === 'discord' ? 'selected' : ''}>Discord</option>
                    <option value="generic" ${m.webhookType === 'generic' ? 'selected' : ''}>JSON / n8n / Zapier</option>
                  </select>
                </div>
              </div>
              <div style="display:flex;gap:8px;justify-content:flex-end;">
                <button type="button" class="btn btn-secondary btn-sm mon-edit-cancel" data-id="${escapeHtml(m.id)}">Cancel</button>
                <button type="submit" class="btn btn-accent btn-sm">Save Changes</button>
              </div>
            </form>
          </div>`
        )
        .join('')
    : `<div class="card muted" style="text-align:center;padding:28px;">
        <strong style="color:var(--text);display:block;margin-bottom:6px;">No monitors in your private workspace yet</strong>
        Add any URL above—or run an instant audit on the homepage and click <em>"Monitor Free Automatically"</em>.
      </div>`;

  const driftHtml = params.driftEvents.length
    ? params.driftEvents
        .map((ev) => {
          const isSimulated = ev.changes.some(
            (c) => c.currentValue.includes('[Simulated') || c.title.includes('[Simulated')
          );
          return `<div class="card" style="margin-bottom:12px;padding:18px 20px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                ${severityPill(ev.severity)}
                ${isSimulated ? '<span class="pill pill-indigo">SIMULATED TEST</span>' : ''}
                <strong>${escapeHtml(ev.monitorName ?? ev.monitorId)}</strong>
                <span class="dim mono" style="font-size:12px;word-break:break-all;">${escapeHtml(ev.monitorUrl ?? '')}</span>
              </div>
              <div class="dim" style="font-size:12px;">
                ${escapeHtml(new Date(ev.createdAt).toLocaleString())} ·
                Alert: ${ev.webhookDelivered ? '<span style="color:var(--emerald);">Delivered</span>' : `<span class="dim">${escapeHtml(ev.webhookResponse ?? 'No alert channel set')}</span>`}
              </div>
            </div>
            <ul style="margin:6px 0 12px;padding-left:18px;font-size:13.5px;display:grid;gap:4px;">
              ${ev.changes
                .map(
                  (c) => `<li><strong>${escapeHtml(c.title)}</strong>: <span class="mono dim">${escapeHtml(c.previousValue)}</span> → <span class="mono" style="color:#ff8a8a;">${escapeHtml(c.currentValue)}</span></li>`
                )
                .join('')}
            </ul>
            <div style="font-size:12.5px;">
              <a href="/report/${escapeHtml(ev.previousAuditId)}">Baseline Report</a> ·
              <a href="/report/${escapeHtml(ev.currentAuditId)}?baseline=${escapeHtml(ev.previousAuditId)}">View Drift Diff Report →</a>
            </div>
          </div>`;
        })
        .join('')
    : `<div class="card muted">No drift events recorded yet. Click <strong>Simulate Drift</strong> on any monitor to preview Before → After diff alerts and test your Email/Slack/Discord delivery.</div>`;

  const body = `
    <div class="container" style="padding-top:30px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:20px;">
        <div>
          <div class="eyebrow" style="margin-bottom:6px;"><span class="eyebrow-dot"></span>${params.currentUser ? `SIGNED IN · ${escapeHtml(params.currentUser.email.toUpperCase())}` : 'GUEST WORKSPACE · SIGN IN TO SYNC ACROSS DEVICES'}</div>
          <h1 style="margin:0 0 6px;font-size:1.85rem;letter-spacing:-0.025em;">Monitors &amp; Drift Command Center</h1>
          <p class="muted" style="margin:0;">${params.currentUser ? 'Your monitors, email alerts, and webhooks are synced to your account across all devices.' : 'Your monitors stay private to this browser. Sign in with email anytime to sync across devices.'}</p>
        </div>
        <div class="card" style="padding:12px 18px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
          <div>
            <div class="dim mono" style="font-size:10.5px;text-transform:uppercase;">FREE OPEN ACCESS</div>
            <div style="font-size:13.5px;"><strong style="color:var(--emerald);">${params.monitors.length}/${params.plan.maxMonitors}</strong> active monitors</div>
          </div>
          ${params.currentUser ? '<a href="/#community" class="btn btn-secondary btn-sm">Updates</a>' : '<a href="/login" class="btn btn-primary btn-sm">Sign in with Email →</a>'}
        </div>
      </div>

      ${
        params.currentUser
          ? ''
          : `<div class="card" style="margin-bottom:18px;padding:13px 18px;border-color:rgba(99,102,241,0.3);background:rgba(99,102,241,0.07);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
               <span style="font-size:13.5px;color:#e0e7ff;">Using a temporary browser workspace. <strong>Sign in with email</strong> to keep your monitors permanently—existing monitors merge automatically.</span>
               <a href="/login" class="btn btn-accent btn-sm">Sign in with Email →</a>
             </div>`
      }

      <div id="dashStatus" class="status-banner" style="margin-bottom:16px;"></div>

      <div class="card" style="margin-bottom:22px;">
        <h2 style="margin:0 0 14px;font-size:1.12rem;">Add Recurring URL Monitor</h2>
        <form id="createMonitorForm">
          <div class="grid-4" style="margin-bottom:12px;">
            <div>
              <label class="label" for="monUrl">Target Website URL <span style="color:#ff8a8a;">*</span></label>
              <input id="monUrl" class="input" placeholder="e.g. shopify.com" required />
            </div>
            <div>
              <label class="label" for="monEmail">Alert Email <span class="dim">(recommended)</span></label>
              <input id="monEmail" type="email" class="input" value="${escapeHtml(params.currentUser?.email ?? '')}" placeholder="you@company.com" />
            </div>
            <div>
              <label class="label" for="monInterval">Check Frequency</label>
              <select id="monInterval" class="select">
                <option value="60">Every 1 hour</option>
                <option value="360">Every 6 hours</option>
                <option value="1440" selected>Daily (24 hours)</option>
                <option value="10080">Weekly</option>
              </select>
            </div>
            <div>
              <label class="label" for="monMode">Scanner Mode</label>
              <select id="monMode" class="select">
                <option value="browser">Chromium Deep Scan</option>
                <option value="fast">Fast HTTP (~1s)</option>
              </select>
            </div>
          </div>
          <div class="grid-4" style="align-items:end;">
            <div>
              <label class="label" for="monName">Label <span class="dim">(optional)</span></label>
              <input id="monName" class="input" placeholder="Auto-filled from domain" />
            </div>
            <div style="grid-column:span 2;">
              <label class="label" for="monWebhook">Slack / Discord / n8n Webhook URL <span class="dim">(optional)</span></label>
              <input id="monWebhook" class="input" placeholder="https://hooks.slack.com/services/... or Discord / n8n URL" />
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <select id="monWebhookType" class="select" style="flex:1 1 90px;">
                <option value="slack">Slack</option>
                <option value="discord">Discord</option>
                <option value="generic">JSON</option>
              </select>
              <button id="createMonBtn" type="submit" class="btn btn-primary" style="flex:1 1 130px;">Create Monitor</button>
            </div>
          </div>
        </form>
      </div>

      <div style="margin-bottom:26px;">
        <div class="eyebrow">ACTIVE MONITORS (${params.monitors.length})</div>
        ${monitorCards}
      </div>

      <div style="margin-bottom:26px;">
        <div class="eyebrow">DRIFT ALERT TIMELINE (${params.driftEvents.length})</div>
        ${driftHtml}
      </div>

      <details class="accordion">
        <summary>
          <span>Advanced: Developer API &amp; MCP Key</span>
          <span class="dim mono" style="font-size:12px;">
            <span class="acc-open-label">Expand ↓</span>
            <span class="acc-close-label">Hide ↑</span>
          </span>
        </summary>
        <p class="muted" style="margin:0 0 12px;font-size:13px;">
          Use this workspace key to trigger checks from GitHub Actions, n8n, or the TagDrift MCP server.
          ${params.currentUser ? `Synced to your account (${escapeHtml(params.currentUser.email)}).` : 'Isolated privately to this browser via an HttpOnly session cookie.'}
        </p>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <code id="workspaceApiKey" style="display:inline-block;padding:8px 12px;">${escapeHtml(params.plan.apiKey)}</code>
          <button type="button" id="copyApiKeyBtn" class="btn btn-secondary btn-sm">Copy API Key</button>
        </div>
      </details>
    </div>
  `;

  const extraScripts = `<script>
    const dashStatus = document.getElementById('dashStatus');
    function showDash(type, msg) {
      dashStatus.className = 'status-banner show ' + type;
      dashStatus.textContent = msg;
      dashStatus.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    document.getElementById('createMonitorForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('createMonBtn');
      btn.disabled = true;
      showDash('loading', 'Creating private monitor and running initial baseline scan...');
      try {
        const res = await fetch('/api/monitors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: document.getElementById('monName').value.trim(),
            url: document.getElementById('monUrl').value.trim(),
            emailTarget: document.getElementById('monEmail').value.trim() || null,
            intervalMinutes: Number(document.getElementById('monInterval').value),
            scanMode: document.getElementById('monMode').value,
            webhookUrl: document.getElementById('monWebhook').value.trim() || null,
            webhookType: document.getElementById('monWebhookType').value,
            runInitialCheck: true
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to create monitor');
        window.location.reload();
      } catch (err) {
        showDash('error', err.message);
        btn.disabled = false;
      }
    });

    document.querySelectorAll('.mon-edit-toggle').forEach(b => {
      b.addEventListener('click', () => {
        document.getElementById('edit-' + b.dataset.id)?.classList.toggle('open');
      });
    });
    document.querySelectorAll('.mon-edit-cancel').forEach(b => {
      b.addEventListener('click', () => {
        document.getElementById('edit-' + b.dataset.id)?.classList.remove('open');
      });
    });

    document.querySelectorAll('.mon-edit-form').forEach(f => {
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = f.dataset.id;
        const errBox = f.querySelector('.edit-error');
        errBox.className = 'status-banner edit-error show loading';
        errBox.textContent = 'Saving monitor alert & schedule settings...';
        try {
          const res = await fetch('/api/monitors/' + id, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              emailTarget: f.emailTarget.value.trim() || null,
              webhookUrl: f.webhookUrl.value.trim() || null,
              webhookType: f.webhookType.value,
              intervalMinutes: Number(f.intervalMinutes.value)
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Update failed');
          window.location.reload();
        } catch (err) {
          errBox.className = 'status-banner edit-error show error';
          errBox.textContent = err.message;
        }
      });
    });

    document.querySelectorAll('.mon-baseline').forEach(b => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        showDash('loading', 'Updating baseline to latest snapshot...');
        try {
          const res = await fetch('/api/monitors/' + b.dataset.id + '/baseline', { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not update baseline');
          window.location.reload();
        } catch (err) {
          showDash('error', err.message);
          b.disabled = false;
        }
      });
    });

    document.querySelectorAll('.mon-toggle').forEach(b => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        const currentlyActive = b.dataset.active === '1';
        try {
          const res = await fetch('/api/monitors/' + b.dataset.id, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: !currentlyActive })
          });
          if (!res.ok) throw new Error('Could not toggle monitor');
          window.location.reload();
        } catch (err) {
          showDash('error', err.message);
          b.disabled = false;
        }
      });
    });

    document.querySelectorAll('.mon-check').forEach(b => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        showDash('loading', 'Running live drift check against baseline...');
        try {
          const res = await fetch('/api/monitors/' + b.dataset.id + '/check', { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Check failed');
          showDash('ok', 'Check complete! Score: ' + data.audit.score + '/100. Drift detected: ' + (data.driftEvent ? data.driftEvent.changes.length + ' change(s)' : 'None'));
          setTimeout(() => window.location.reload(), 900);
        } catch (err) {
          showDash('error', err.message);
          b.disabled = false;
        }
      });
    });

    document.querySelectorAll('.mon-sim').forEach(b => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        showDash('loading', 'Simulating a staging noindex leak + dropped tracking tag and firing alert...');
        try {
          const res = await fetch('/api/monitors/' + b.dataset.id + '/simulate-drift', { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Simulation failed');
          window.location.reload();
        } catch (err) {
          showDash('error', err.message);
          b.disabled = false;
        }
      });
    });

    document.querySelectorAll('.mon-del-arm').forEach(b => {
      b.addEventListener('click', () => {
        const group = b.closest('.mon-del-group');
        b.style.display = 'none';
        group.querySelector('.mon-del-confirm').style.display = 'inline-flex';
        group.querySelector('.mon-del-cancel').style.display = 'inline-flex';
      });
    });
    document.querySelectorAll('.mon-del-cancel').forEach(b => {
      b.addEventListener('click', () => {
        const group = b.closest('.mon-del-group');
        group.querySelector('.mon-del-arm').style.display = 'inline-flex';
        group.querySelector('.mon-del-confirm').style.display = 'none';
        b.style.display = 'none';
      });
    });
    document.querySelectorAll('.mon-del-confirm').forEach(b => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        b.textContent = 'Deleting...';
        const res = await fetch('/api/monitors/' + b.dataset.id, { method: 'DELETE' });
        if (res.ok) window.location.reload();
      });
    });

    document.getElementById('copyApiKeyBtn')?.addEventListener('click', async (e) => {
      const key = document.getElementById('workspaceApiKey')?.textContent || '';
      try {
        await navigator.clipboard.writeText(key.trim());
        e.target.textContent = 'API Key Copied ✓';
        setTimeout(() => { e.target.textContent = 'Copy API Key'; }, 1800);
      } catch {
        e.target.textContent = 'Select & Copy Key';
      }
    });
  </script>`;

  return renderLayout({
    title: 'Private Free Monitors & Drift Dashboard — TagDrift',
    description: 'Manage private automated tracking pixel, Consent Mode v2, and SEO drift monitors with Slack, Discord, and n8n alerts.',
    canonicalPath: '/dashboard',
    appUrl: params.appUrl,
    activeNav: 'dashboard',
    currentUser: params.currentUser,
    noIndex: true,
    body,
    extraScripts,
  });
}

export function renderIntegrationPage(data: IntegrationPageData, appUrl: string, currentUser?: AuthUser | null): string {
  const otherLinks = INTEGRATION_PAGES.filter((p) => p.slug !== data.slug)
    .map((p) => `<a href="/integrations/${escapeHtml(p.slug)}" class="btn btn-secondary btn-sm">${escapeHtml(p.name)}</a>`)
    .join(' ');

  const body = `
    <div class="container" style="padding-top:40px;">
      <div style="max-width:900px;margin:0 auto;">
        <div class="eyebrow"><span class="eyebrow-dot"></span>INTEGRATION · ${escapeHtml(data.name.toUpperCase())}</div>
        <h1 class="two-tone-h2" style="font-size:clamp(1.75rem,3.4vw,2.55rem);margin-bottom:12px;">${escapeHtml(data.headline)}</h1>
        <p class="muted" style="font-size:1.02rem;margin:0 0 24px;">${escapeHtml(data.description)}</p>

        <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:28px;">
          <a href="/" class="btn btn-primary">Run Free ${escapeHtml(data.name)} Audit →</a>
          <a href="/dashboard" class="btn btn-secondary">Set Up Free Monitor</a>
        </div>

        <div class="grid-2" style="margin-bottom:20px;">
          <div class="card">
            <div class="eyebrow">SILENT FAILURES</div>
            <h2 style="margin:0 0 10px;font-size:1.15rem;">Common ${escapeHtml(data.name)} Regressions</h2>
            <ul style="margin:0;padding-left:18px;color:var(--text-muted);font-size:14px;">
              ${data.painPoints.map((p) => `<li style="margin-bottom:8px;">${escapeHtml(p)}</li>`).join('')}
            </ul>
          </div>
          <div class="card">
            <div class="eyebrow">AUTOMATED CHECKS</div>
            <h2 style="margin:0 0 10px;font-size:1.15rem;">What TagDrift Watches</h2>
            <ul style="margin:0;padding-left:18px;color:#a7f3d0;font-size:14px;">
              ${data.checks.map((c) => `<li style="margin-bottom:8px;">${escapeHtml(c)}</li>`).join('')}
            </ul>
          </div>
        </div>

        <div class="card" style="margin-bottom:24px;">
          <div class="eyebrow">QUICK SETUP</div>
          <pre>${escapeHtml(data.setupSnippet)}</pre>
        </div>

        <div>
          <div class="dim" style="font-size:12.5px;margin-bottom:10px;">Other Integrations:</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">${otherLinks}</div>
        </div>
      </div>
    </div>
  `;

  return renderLayout({
    title: `${data.headline} — TagDrift`,
    description: data.description,
    canonicalPath: `/integrations/${data.slug}`,
    appUrl,
    currentUser,
    body,
  });
}

export function renderComparePage(data: ComparePageData, appUrl: string, currentUser?: AuthUser | null): string {
  const otherLinks = COMPARE_PAGES.filter((p) => p.slug !== data.slug)
    .map((p) => `<a href="/compare/${escapeHtml(p.slug)}" class="btn btn-secondary btn-sm">vs ${escapeHtml(p.competitor)}</a>`)
    .join(' ');

  const body = `
    <div class="container" style="padding-top:40px;">
      <div style="max-width:920px;margin:0 auto;">
        <div class="eyebrow"><span class="eyebrow-dot"></span>COMPARISON</div>
        <h1 class="two-tone-h2" style="font-size:clamp(1.75rem,3.4vw,2.6rem);margin-bottom:10px;">
          TagDrift vs ${escapeHtml(data.competitor)}. <span>${escapeHtml(data.tagline)}</span>
        </h1>
        <p class="muted" style="margin:0 0 24px;font-size:15px;">${escapeHtml(data.summary)}</p>

        <div class="card" style="margin-bottom:24px;">
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Capability</th><th style="color:var(--emerald);">TagDrift</th><th>${escapeHtml(data.competitor)}</th></tr>
              </thead>
              <tbody>
                ${data.rows
                  .map(
                    (r) => `<tr>
                      <td><strong>${escapeHtml(r.feature)}</strong></td>
                      <td style="color:#a7f3d0;">${escapeHtml(r.tagdrift)}</td>
                      <td class="muted">${escapeHtml(r.competitor)}</td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin-bottom:24px;">
          <div>
            <h2 style="margin:0 0 4px;font-size:1.2rem;">Try TagDrift free in 10 seconds</h2>
            <p class="muted" style="margin:0;font-size:14px;">100% free open access—no login, no credit card, no sales call.</p>
          </div>
          <a href="/" class="btn btn-primary">Run Free Site Audit →</a>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:18px;">
          <span class="dim" style="font-size:12.5px;">More Comparisons:</span> ${otherLinks}
        </div>
        <p class="dim" style="font-size:12px;margin:0;">
          All product names, logos, and trademarks are the property of their respective owners. Comparisons are based on publicly available documentation and pricing.
        </p>
      </div>
    </div>
  `;

  return renderLayout({
    title: `TagDrift vs ${data.competitor} — Free Tracking & Consent Drift Monitor`,
    description: data.summary,
    canonicalPath: `/compare/${data.slug}`,
    appUrl,
    currentUser,
    body,
  });
}

export function renderPrivacyPage(appUrl: string, currentUser?: AuthUser | null): string {
  const body = `
    <div class="container" style="padding-top:40px;">
      <div style="max-width:820px;margin:0 auto;">
        <div class="eyebrow"><span class="eyebrow-dot"></span>LEGAL &amp; PRIVACY</div>
        <h1 style="font-size:2.1rem;margin:0 0 10px;letter-spacing:-0.025em;">Privacy Policy</h1>
        <p class="dim" style="margin:0 0 24px;font-size:13px;">Last updated: ${new Date().toISOString().slice(0, 10)}</p>

        <div class="card" style="display:grid;gap:18px;font-size:14.5px;color:#cbd5e1;">
          <div>
            <h2 style="margin:0 0 6px;font-size:1.1rem;color:var(--text);">1. What Information We Store</h2>
            <p class="muted" style="margin:0;">TagDrift is designed to work with minimal data and no forced account registration. We store only:</p>
            <ul class="muted" style="margin:8px 0 0;padding-left:18px;">
              <li><strong>Submitted Website URLs &amp; Technical Snapshots:</strong> Public HTML/header/tag diagnostic metadata generated when you run an audit or monitor. Audit reports are unlisted (<code>noindex</code>) and accessible via their random link.</li>
              <li><strong>Optional Webhook URLs:</strong> If you configure Slack, Discord, or n8n/Zapier drift alerts, we store the webhook URL solely to deliver alerts.</li>
              <li><strong>Private Workspace Cookie (<code>td_ws</code>):</strong> An <code>HttpOnly</code> functional session cookie used strictly to isolate your monitors and recent scan history from other visitors.</li>
              <li><strong>Optional Waitlist Email:</strong> Only if you voluntarily enter your email for product updates. We never sell or rent email addresses.</li>
            </ul>
          </div>

          <div>
            <h2 style="margin:0 0 6px;font-size:1.1rem;color:var(--text);">2. Advertising &amp; Third-Party Services</h2>
            <p class="muted" style="margin:0;">TagDrift may display non-intrusive developer sponsorships or third-party advertising (such as Google AdSense or EthicalAds) in the future to keep core utilities free. Third-party ad partners may use cookies according to their own privacy policies.</p>
          </div>

          <div>
            <h2 style="margin:0 0 6px;font-size:1.1rem;color:var(--text);">3. Data Deletion &amp; Site Opt-Out</h2>
            <p class="muted" style="margin:0;">You can delete any monitor immediately from your Dashboard. Website owners who wish to request removal of an unlisted audit snapshot or opt a domain out of scans can contact the site operator via the contact details published on the hosting domain.</p>
          </div>
        </div>
      </div>
    </div>
  `;

  return renderLayout({
    title: 'Privacy Policy — TagDrift',
    description: 'TagDrift Privacy Policy detailing minimal data storage, private workspace cookies, and site opt-out procedures.',
    canonicalPath: '/privacy',
    appUrl,
    currentUser,
    body,
  });
}

export function renderTermsPage(appUrl: string, currentUser?: AuthUser | null): string {
  const body = `
    <div class="container" style="padding-top:40px;">
      <div style="max-width:820px;margin:0 auto;">
        <div class="eyebrow"><span class="eyebrow-dot"></span>LEGAL &amp; TERMS</div>
        <h1 style="font-size:2.1rem;margin:0 0 10px;letter-spacing:-0.025em;">Terms of Service</h1>
        <p class="dim" style="margin:0 0 24px;font-size:13px;">Last updated: ${new Date().toISOString().slice(0, 10)}</p>

        <div class="card" style="display:grid;gap:18px;font-size:14.5px;color:#cbd5e1;">
          <div>
            <h2 style="margin:0 0 6px;font-size:1.1rem;color:var(--text);">1. Authorized &amp; Acceptable Use</h2>
            <p class="muted" style="margin:0;">You agree to use TagDrift only to inspect public webpages that you own, operate, or have authorization to audit. You must not use TagDrift to overload third-party servers, bypass authentication or CAPTCHAs, probe private/internal networks, or conduct unlawful scraping.</p>
          </div>

          <div>
            <h2 style="margin:0 0 6px;font-size:1.1rem;color:var(--text);">2. Not Legal, Privacy, or GDPR Compliance Advice</h2>
            <p class="muted" style="margin:0;">TagDrift provides automated technical diagnostics (such as decoding Google Consent Mode v2 <code>gcd</code>/<code>gcs</code> strings, checking <code>robots.txt</code>, and detecting marketing tags). Outputs are informational engineering signals only and do <strong>not</strong> constitute legal, regulatory, GDPR, CCPA, or DMA compliance advice. Always consult qualified legal counsel for regulatory compliance.</p>
          </div>

          <div>
            <h2 style="margin:0 0 6px;font-size:1.1rem;color:var(--text);">3. Provided "AS-IS" Without Warranty</h2>
            <p class="muted" style="margin:0;">TagDrift is provided on an "AS-IS" and "AS-AVAILABLE" basis without warranties of any kind. We do not guarantee uninterrupted monitoring, complete tag detection across every browser/region, or freedom from false positives. In no event shall the operator be liable for indirect, incidental, or consequential damages, including lost ad spend or search rankings.</p>
          </div>

          <div>
            <h2 style="margin:0 0 6px;font-size:1.1rem;color:var(--text);">4. Trademarks</h2>
            <p class="muted" style="margin:0;">Google, Google Analytics, Google Tag Manager, Shopify, Meta, TikTok, Slack, Discord, and all other third-party product names mentioned on this site are trademarks of their respective owners. TagDrift is an independent tool and is not affiliated with or endorsed by them.</p>
          </div>
        </div>
      </div>
    </div>
  `;

  return renderLayout({
    title: 'Terms of Service — TagDrift',
    description: 'TagDrift Terms of Service covering authorized use, technical diagnostics disclaimer, and limitation of liability.',
    canonicalPath: '/terms',
    appUrl,
    currentUser,
    body,
  });
}

export function renderLoginPage(params: {
  appUrl: string;
  currentUser?: AuthUser | null;
  errorMessage?: string;
}): string {
  const body = `
    <div class="container" style="padding-top:52px;">
      <div style="max-width:460px;margin:0 auto;">
        <div class="card" style="padding:30px;background:radial-gradient(circle at 50% 0%, rgba(99,102,241,0.16), transparent 55%), linear-gradient(180deg, rgba(20,22,32,0.94), rgba(11,13,20,0.97));">
          <div class="eyebrow"><span class="eyebrow-dot"></span>PASSWORDLESS EMAIL SIGN-IN</div>
          <h1 style="margin:0 0 8px;font-size:1.75rem;letter-spacing:-0.025em;">Sign in to TagDrift</h1>
          <p class="muted" style="margin:0 0 22px;font-size:14px;">
            Enter your email to get a 1-click sign-in link &amp; 6-digit code. No password required—any monitors in this browser will merge into your account automatically.
          </p>

          ${
            params.errorMessage
              ? `<div id="initialLoginError" class="status-banner show error" style="margin-bottom:16px;">${escapeHtml(params.errorMessage)}</div>`
              : ''
          }

          <form id="loginEmailForm">
            <label class="label" for="loginEmail">Work or Personal Email</label>
            <input id="loginEmail" type="email" class="input" placeholder="you@company.com" required autocomplete="email" style="margin-bottom:12px;" />
            <button id="sendCodeBtn" type="submit" class="btn btn-primary" style="width:100%;">Send Sign-In Code &amp; Link →</button>
          </form>

          <form id="verifyCodeForm" style="display:none;margin-top:18px;padding-top:18px;border-top:1px solid var(--border);">
            <label class="label" for="loginCode">Enter 6-Digit Verification Code</label>
            <input id="loginCode" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" class="input mono" placeholder="123456" required style="letter-spacing:0.25em;font-size:1.15rem;text-align:center;margin-bottom:12px;" />
            <button id="verifyCodeBtn" type="submit" class="btn btn-accent" style="width:100%;">Verify &amp; Open Dashboard →</button>
            <button id="changeEmailBtn" type="button" class="btn btn-secondary btn-sm" style="width:100%;margin-top:8px;">Use a different email</button>
          </form>

          <div id="loginStatus" class="status-banner"></div>
          <div id="sandboxHint" class="status-banner" style="background:rgba(62,207,142,0.08);border:1px solid rgba(62,207,142,0.28);color:#a7f3d0;"></div>
        </div>

        <p class="dim" style="text-align:center;font-size:12px;margin-top:16px;">
          By signing in, you agree to our <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.
        </p>
      </div>
    </div>
  `;

  const extraScripts = `<script>
    const emailForm = document.getElementById('loginEmailForm');
    const codeForm = document.getElementById('verifyCodeForm');
    const emailInput = document.getElementById('loginEmail');
    const codeInput = document.getElementById('loginCode');
    const sendBtn = document.getElementById('sendCodeBtn');
    const verifyBtn = document.getElementById('verifyCodeBtn');
    const statusBox = document.getElementById('loginStatus');
    const sandboxHint = document.getElementById('sandboxHint');

    let pendingEmail = '';

    emailForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = emailInput.value.trim();
      if (!email) return;
      const initErr = document.getElementById('initialLoginError');
      if (initErr) initErr.style.display = 'none';
      sendBtn.disabled = true;
      sendBtn.textContent = 'Sending code...';
      statusBox.className = 'status-banner show loading';
      statusBox.textContent = 'Generating secure sign-in link & 6-digit code...';
      sandboxHint.className = 'status-banner';

      try {
        const res = await fetch('/api/auth/request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not send login code');
        pendingEmail = email;
        statusBox.className = 'status-banner show ok';
        statusBox.textContent = data.message;
        codeForm.style.display = 'block';
        codeInput.focus();

        if (data.devPreview) {
          sandboxHint.className = 'status-banner show';
          sandboxHint.innerHTML =
            '<div style="margin-bottom:8px;"><strong>Local Sandbox Mode</strong> — 6-digit code: <code style="font-size:1rem;">' +
            data.devPreview.code +
            '</code></div><a href="' +
            data.devPreview.magicUrl +
            '" class="btn btn-primary btn-sm" style="width:100%;">Click Instant Magic Link →</a>';
        }
      } catch (err) {
        statusBox.className = 'status-banner show error';
        statusBox.textContent = err.message;
      } finally {
        sendBtn.disabled = false;
        sendBtn.textContent = 'Resend Sign-In Code';
      }
    });

    codeForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = codeInput.value.trim();
      if (!code || !pendingEmail) return;
      verifyBtn.disabled = true;
      verifyBtn.textContent = 'Verifying...';
      statusBox.className = 'status-banner show loading';
      statusBox.textContent = 'Verifying code and syncing your workspace...';

      try {
        const res = await fetch('/api/auth/verify-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: pendingEmail, code })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Invalid or expired code');
        window.location.href = '/dashboard';
      } catch (err) {
        statusBox.className = 'status-banner show error';
        statusBox.textContent = err.message;
        verifyBtn.disabled = false;
        verifyBtn.textContent = 'Verify & Open Dashboard →';
      }
    });

    document.getElementById('changeEmailBtn')?.addEventListener('click', () => {
      codeForm.style.display = 'none';
      sandboxHint.className = 'status-banner';
      statusBox.className = 'status-banner';
      codeInput.value = '';
      emailInput.focus();
      sendBtn.textContent = 'Send Sign-In Code & Link →';
    });
  </script>`;

  return renderLayout({
    title: 'Sign in with Email — TagDrift',
    description: 'Passwordless email sign-in for TagDrift using a 1-click magic link or 6-digit code.',
    canonicalPath: '/login',
    appUrl: params.appUrl,
    activeNav: 'login',
    currentUser: params.currentUser,
    noIndex: true,
    body,
    extraScripts,
  });
}

export function renderNotFoundPage(params: {
  appUrl: string;
  title?: string;
  message?: string;
  currentUser?: AuthUser | null;
}): string {
  const heading = params.title ?? 'Page not found';
  const desc = params.message ?? 'The report or page you are looking for does not exist or may have been removed.';
  const body = `
    <div class="container" style="padding:72px 20px;">
      <div class="card" style="max-width:560px;margin:0 auto;text-align:center;padding:38px 28px;">
        <span class="pill pill-warning">HTTP 404</span>
        <h1 style="margin:14px 0 8px;font-size:1.9rem;letter-spacing:-0.025em;">${escapeHtml(heading)}</h1>
        <p class="muted" style="margin:0 0 24px;font-size:14.5px;">${escapeHtml(desc)}</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <a href="/" class="btn btn-primary">Run a Free Site Audit →</a>
          <a href="/dashboard" class="btn btn-secondary">Open Dashboard</a>
        </div>
      </div>
    </div>
  `;

  return renderLayout({
    title: `${heading} — TagDrift`,
    description: desc,
    canonicalPath: '/404',
    appUrl: params.appUrl,
    currentUser: params.currentUser,
    noIndex: true,
    body,
  });
}

export function renderUnsubscribePage(params: {
  appUrl: string;
  monitorName: string | null;
  currentUser?: AuthUser | null;
}): string {
  const body = `
    <div class="container" style="padding:72px 20px;">
      <div class="card" style="max-width:560px;margin:0 auto;text-align:center;padding:36px 28px;">
        <span class="pill ${params.monitorName ? 'pill-pass' : 'pill-warning'}">${params.monitorName ? 'ALERTS PAUSED' : 'INVALID LINK'}</span>
        <h1 style="margin:14px 0 8px;font-size:1.75rem;letter-spacing:-0.025em;">
          ${params.monitorName ? `Paused email alerts for ${escapeHtml(params.monitorName)}` : 'Unsubscribe link not found'}
        </h1>
        <p class="muted" style="margin:0 0 24px;font-size:14.5px;">
          ${params.monitorName ? 'This monitor has been paused and its alert email cleared. You can re-enable it anytime from your Dashboard.' : 'This unsubscribe link may already have been used or belongs to a deleted monitor.'}
        </p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <a href="/dashboard" class="btn btn-primary">Open Dashboard →</a>
          <a href="/" class="btn btn-secondary">Back to TagDrift</a>
        </div>
      </div>
    </div>
  `;
  return renderLayout({
    title: 'Email Alerts Unsubscribed — TagDrift',
    description: 'Manage TagDrift email alert subscription.',
    canonicalPath: '/monitors/unsubscribe',
    appUrl: params.appUrl,
    currentUser: params.currentUser,
    noIndex: true,
    body,
  });
}

export function renderAdminPage(params: {
  appUrl: string;
  stats: AdminStats;
  queueStats: { active: number; queued: number; maxConcurrent: number };
  adminQuerySuffix: string;
  currentUser?: AuthUser | null;
}): string {
  const { stats, queueStats, adminQuerySuffix } = params;
  const body = `
    <div class="container" style="padding-top:34px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:22px;">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span>FOUNDER OBSERVABILITY COCKPIT</div>
          <h1 style="margin:0 0 6px;font-size:1.85rem;letter-spacing:-0.025em;">TagDrift Admin Analytics</h1>
          <p class="muted" style="margin:0;">Live usage funnel, monitor health, Chromium queue, and CSV exports.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="/admin/export/waitlist${escapeHtml(adminQuerySuffix)}" class="btn btn-primary btn-sm">Export Waitlist CSV (${stats.waitlistCount})</a>
          <a href="/admin/export/users${escapeHtml(adminQuerySuffix)}" class="btn btn-secondary btn-sm">Export Users CSV (${stats.totalUsers})</a>
        </div>
      </div>

      <div class="grid-4" style="margin-bottom:20px;">
        <div class="card"><div class="eyebrow" style="margin-bottom:4px;">AUDITS (24H / 7D / TOTAL)</div><div style="font-size:1.55rem;font-weight:700;">${stats.auditsLast24h} <span class="dim" style="font-size:1rem;">/ ${stats.auditsLast7d} / ${stats.totalAudits}</span></div></div>
        <div class="card"><div class="eyebrow" style="margin-bottom:4px;">SIGNED-IN USERS / WAITLIST</div><div style="font-size:1.55rem;font-weight:700;color:var(--emerald);">${stats.totalUsers} <span class="dim" style="font-size:1rem;">/ ${stats.waitlistCount}</span></div></div>
        <div class="card"><div class="eyebrow" style="margin-bottom:4px;">ACTIVE / FAILING MONITORS</div><div style="font-size:1.55rem;font-weight:700;">${stats.activeMonitors} <span class="dim" style="font-size:1rem;">/ ${stats.failingMonitors} failing</span></div></div>
        <div class="card"><div class="eyebrow" style="margin-bottom:4px;">CHROMIUM QUEUE / DB SIZE</div><div style="font-size:1.55rem;font-weight:700;">${queueStats.active}/${queueStats.maxConcurrent} <span class="dim" style="font-size:1rem;">(${queueStats.queued} q · ${stats.dbSizeKb} KB)</span></div></div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="eyebrow">TOOL &amp; FUNNEL EVENTS (LAST 7 DAYS)</div>
          <table>
            <thead><tr><th>Event</th><th>Count</th></tr></thead>
            <tbody>
              ${stats.eventCounts7d.length ? stats.eventCounts7d.map((e) => `<tr><td class="mono">${escapeHtml(e.event)}</td><td><strong>${e.count}</strong></td></tr>`).join('') : '<tr><td colspan="2" class="muted">No events logged yet.</td></tr>'}
            </tbody>
          </table>
        </div>
        <div class="card">
          <div class="eyebrow">TOP SCANNED DOMAINS (LAST 7 DAYS)</div>
          <table>
            <thead><tr><th>Hostname</th><th>Scans</th></tr></thead>
            <tbody>
              ${stats.topHosts7d.length ? stats.topHosts7d.map((h) => `<tr><td class="mono">${escapeHtml(h.hostname)}</td><td><strong>${h.count}</strong></td></tr>`).join('') : '<tr><td colspan="2" class="muted">No scans yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  return renderLayout({
    title: 'Admin Analytics — TagDrift',
    description: 'Founder telemetry cockpit for TagDrift.',
    canonicalPath: '/admin',
    appUrl: params.appUrl,
    currentUser: params.currentUser,
    noIndex: true,
    body,
  });
}
