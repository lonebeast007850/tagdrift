export interface IntegrationPageData {
  slug: string;
  name: string;
  headline: string;
  description: string;
  painPoints: string[];
  checks: string[];
  setupSnippet: string;
}

export interface ComparePageData {
  slug: string;
  competitor: string;
  competitorPrice: string;
  tagline: string;
  summary: string;
  rows: Array<{ feature: string; tagdrift: string; competitor: string }>;
}

export const INTEGRATION_PAGES: IntegrationPageData[] = [
  {
    slug: 'shopify',
    name: 'Shopify',
    headline: 'Monitor Shopify GA4, Meta Pixel & Consent Drift Automatically',
    description:
      'Shopify theme edits and privacy app updates routinely drop Meta Pixel events or freeze Google Consent Mode in G100. TagDrift audits your storefront automatically and alerts Slack before ad ROAS collapses.',
    painPoints: [
      'Shopify theme pushes accidentally strip custom GTM snippets from theme.liquid.',
      'Cookie banner apps update and leave Google Consent Mode v2 stuck at G100 even after shoppers click Accept.',
      'App embeds introduce unhandled JS errors or broken third-party scripts on high-intent product pages.',
    ],
    checks: [
      'GA4 (G-XXXX), Meta Pixel, TikTok Pixel & Shopify Privacy detection',
      'Live browser network beacon verification (pre-consent & post-Accept)',
      'robots.txt & accidental noindex protection for collection/product pages',
      'Free daily or hourly Slack/Discord drift alerts during open access',
    ],
    setupSnippet: `POST /api/monitors
{
  "name": "Shopify Production Storefront",
  "url": "https://yourstore.com",
  "intervalMinutes": 360,
  "webhookType": "slack",
  "webhookUrl": "https://hooks.slack.com/services/YOUR/WEBHOOK/URL"
}`,
  },
  {
    slug: 'google-tag-manager',
    name: 'Google Tag Manager (GTM)',
    headline: 'Automated Google Tag Manager & Consent Mode v2 Drift Monitoring',
    description:
      'Stop discovering broken GTM publishes three weeks later when your client asks why Google Ads conversions fell to zero. TagDrift watches every GTM container ID, gcd/gcs consent signal, and firing beacon.',
    painPoints: [
      'A single GTM container publish accidentally introduces duplicate GTM containers or drops a GA4 tag.',
      'Consent Initialization triggers misconfigure ad_user_data / ad_personalization (gcd code "l").',
      'Marketing pixels fire before Cookiebot, OneTrust, or CookieYes consent is granted.',
    ],
    checks: [
      'Duplicate GTM container ID detection',
      'Full 4-signal Google Consent Mode v2 (gcd & gcs) decoding',
      'Active Accept-All banner click test to catch stuck G100 bugs',
      'Instant diff alerts when any tag ID disappears or changes',
    ],
    setupSnippet: `# Decode any GA4 /g/collect gcd parameter via TagDrift API:
curl "https://your-tagdrift-host/api/tools/gcd-decode?input=13r3r3r3r5"`,
  },
  {
    slug: 'webflow',
    name: 'Webflow',
    headline: 'Catch Accidental Webflow Staging Noindex & Broken Scripts Before Traffic Drops',
    description:
      'Webflow sites frequently lose organic rankings overnight when indexing toggles, custom head scripts, or OpenGraph preview images drift between publishes.',
    painPoints: [
      'Staging subdomain indexing rules accidentally carry into production custom domains.',
      'Custom code embeds break GA4/Meta tracking or throw uncaught JavaScript errors.',
      'OpenGraph images return 404 after CMS asset cleanup, breaking Slack and LinkedIn previews.',
    ],
    checks: [
      'Continuous robots.txt & meta robots noindex leak monitoring',
      'OpenGraph og:image HTTP 200 verification',
      'Tracking tag & third-party script error alerting',
      'Zero code installation required — external headless browser checks',
    ],
    setupSnippet: `# Zero-install monitoring: just paste your live Webflow URL in TagDrift Dashboard
# and connect your Slack or Discord webhook.`,
  },
  {
    slug: 'wordpress',
    name: 'WordPress & WooCommerce',
    headline: 'Protect WordPress & WooCommerce From Plugin Updates Breaking Pixels & SEO',
    description:
      'WordPress plugin auto-updates (caching plugins, Complianz, CookieYes, Yoast, WooCommerce) silently break analytics scripts and flip "Discourage search engines" flags. TagDrift catches every regression automatically.',
    painPoints: [
      'Script minification/deferral plugins silently break GTM and Meta Pixel firing.',
      'Staging-to-live migrations leave WordPress "noindex" enabled on revenue pages.',
      'CMP plugin updates cause ad pixels to leak before user consent in EU/UK markets.',
    ],
    checks: [
      'Detects Complianz, CookieYes, Cookiebot & OneTrust CMP regressions',
      'Monitors WordPress robots.txt and meta noindex directives',
      'Flags 4xx/5xx broken plugin JS assets and uncaught console errors',
      'Shareable & printable audit report links for agency client reporting',
    ],
    setupSnippet: `# Run an instant WooCommerce check via CLI / REST:
curl -X POST https://your-tagdrift-host/api/audit \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://your-woo-store.com","mode":"browser"}'`,
  },
  {
    slug: 'nextjs',
    name: 'Next.js',
    headline: 'Next.js Production Guardrail: Catch Metadata, robots.ts & Tag Regressions',
    description:
      'One wrong environment variable in Next.js metadata or robots.ts can de-index an entire SaaS overnight. TagDrift runs real Chromium checks on every production deploy window.',
    painPoints: [
      'Preview-branch robots metadata leaks to production via misconfigured VERCEL_ENV checks.',
      'Client hydration errors silently prevent PostHog, GA4, or Stripe.js from initializing.',
      'Dynamic /api/og images fail with 500 errors, leaving broken social cards across X and LinkedIn.',
    ],
    checks: [
      'Real headless Chromium runtime pageerror & console error capture',
      'Next.js robots.txt, X-Robots-Tag, canonical, and og:image 200 status checks',
      'PostHog, Plausible, GA4, Segment, and Stripe.js presence monitoring',
      'CI/CD & MCP server integration for AI coding agents',
    ],
    setupSnippet: `# Trigger a post-deploy check right from GitHub Actions:
curl -X POST https://your-tagdrift-host/api/monitors/YOUR_MONITOR_ID/check \\
  -H "x-api-key: $TAGDRIFT_API_KEY"`,
  },
  {
    slug: 'slack',
    name: 'Slack',
    headline: 'Real-Time Slack Alerts When Production Tags, Pixels, or SEO Break',
    description:
      'Route rich Slack Block Kit alerts straight to your #marketing-ops or #eng-alerts channel the moment a GA4 tag drops, Consent Mode flips to G100, or robots.txt blocks Googlebot.',
    painPoints: [
      'Email alerts get buried while paid campaigns burn budget every hour.',
      'Teams need exact Before → After diffs rather than vague "something changed" pings.',
    ],
    checks: [
      'Native Slack Block Kit formatting with severity emoji and Before → After values',
      'One-click link to the full shareable diff report',
      'Built-in "Simulate Drift & Test Alert" button to verify channel delivery in 5 seconds',
    ],
    setupSnippet: `# Paste your Slack Incoming Webhook URL into any TagDrift monitor:
https://hooks.slack.com/services/YOUR_WORKSPACE/YOUR_CHANNEL/YOUR_TOKEN`,
  },
  {
    slug: 'n8n',
    name: 'n8n',
    headline: 'Trigger n8n Workflows Automatically on Website Tag & SEO Drift',
    description:
      'Connect TagDrift JSON webhooks directly to an n8n Webhook Trigger node—or query TagDrift via MCP—to create Jira/Linear tickets, pause ad campaigns, or notify client Slack channels automatically.',
    painPoints: [
      'Agencies managing 20+ client domains need structured JSON payloads to automate triage.',
      'Manual checking after every client deploy does not scale.',
    ],
    checks: [
      'Clean structured JSON webhook payload (event, severity, monitor, changes[], reportUrl)',
      'REST API for scheduled or deploy-triggered n8n HTTP Request nodes',
      'Official stdio MCP server for AI-agent workflows',
    ],
    setupSnippet: `// Example n8n Webhook payload delivered by TagDrift:
{
  "event": "tagdrift.drift_detected",
  "severity": "critical",
  "monitor": { "name": "Client Store", "url": "https://client.com" },
  "changes": [
    { "title": "Google Analytics 4 disappeared from page", "previousValue": "G-XYZ123", "currentValue": "Not detected" }
  ]
}`,
  },
  {
    slug: 'zapier',
    name: 'Zapier',
    headline: 'Connect TagDrift Tracking Alerts to 6,000+ Apps via Zapier Webhooks',
    description:
      'Send TagDrift critical drift payloads into Zapier Catch Hooks to alert Microsoft Teams, open Asana/ClickUp tasks, log incidents in Airtable, or send SMS warnings.',
    painPoints: [
      'Enterprise tag monitors lock basic webhook automation behind $10,000+/yr contracts.',
      'Marketing ops teams want clean structured fields ready for Zapier filters.',
    ],
    checks: [
      'Instant Zapier Catch Hook compatible JSON schema',
      'Filter by severity ("critical" vs "warning") in Zapier',
      '100% free during open access with no enterprise sales calls',
    ],
    setupSnippet: `# Paste your Zapier Catch Hook URL into TagDrift Monitor -> Webhook URL (Generic JSON):
https://hooks.zapier.com/hooks/catch/123456/abcdef/`,
  },
];

export const COMPARE_PAGES: ComparePageData[] = [
  {
    slug: 'observepoint',
    competitor: 'ObservePoint',
    competitorPrice: 'Enterprise custom (~$15K–$40K+/yr)',
    tagline: 'Free Self-Serve Tag & Consent Mode v2 Monitoring Without Enterprise Sales Calls',
    summary:
      'ObservePoint is built for Fortune 500 enterprises with massive procurement budgets. TagDrift gives indie SaaS founders, Shopify stores, and boutique agencies core revenue-saving protection—GA4/Meta/GTM checks, Consent Mode v2 decoding, and noindex monitoring—100% free during open access.',
    rows: [
      { feature: 'Starting Price', tagdrift: '100% Free during open access (no card required)', competitor: 'Enterprise sales quote ($15K+/yr)' },
      { feature: 'Instant Free Audit (No Login)', tagdrift: 'Yes — results in seconds', competitor: 'Requires demo / gated trial' },
      { feature: 'Google Consent Mode v2 (gcd/gcs) Decoder', tagdrift: 'Built-in + free public tool', competitor: 'Enterprise privacy add-on' },
      { feature: 'robots.txt & noindex Leak Detection', tagdrift: 'Included on every scan', competitor: 'Not core focus' },
      { feature: 'MCP Server for AI Agents', tagdrift: 'Official MCP server included', competitor: 'No' },
      { feature: 'Slack / Discord / n8n Webhooks', tagdrift: 'Included free', competitor: 'Enterprise tier' },
    ],
  },
  {
    slug: 'tag-inspector',
    competitor: 'Tag Inspector',
    competitorPrice: 'Custom agency/enterprise plans',
    tagline: 'A Modern, Fast, Self-Serve Alternative to Tag Inspector',
    summary:
      'TagDrift replaces slow legacy tag audits with a Playwright-powered live browser scanner that checks real network beacons, Consent Mode v2 transitions, JS runtime errors, and SEO indexability in one clean dashboard.',
    rows: [
      { feature: 'Pricing Transparency', tagdrift: '100% Free during open access (no card required)', competitor: 'Demo / custom quote required' },
      { feature: 'Live Network Beacon Inspection', tagdrift: 'Real headless Chromium', competitor: 'Scan-based' },
      { feature: 'Accept-All Consent Update Test', tagdrift: 'Automated pre- & post-Accept check', competitor: 'Complex rule setup' },
      { feature: 'Accidental noindex & OG Image Checks', tagdrift: 'Built-in automatically', competitor: 'Not included' },
      { feature: 'Shareable Client Audit URLs', tagdrift: 'Instant public link + Print PDF', competitor: 'Account-gated' },
    ],
  },
  {
    slug: 'hexowatch',
    competitor: 'Hexowatch',
    competitorPrice: '$29–$99+/mo (generic page diffing)',
    tagline: 'Purpose-Built Tracking & Revenue Drift vs Noisy Generic HTML Diffs',
    summary:
      'Generic website change monitors spam your inbox every time a timestamp, carousel, or blog post updates. TagDrift ignores cosmetic HTML noise and alerts strictly on revenue killers: dropped GA4/Meta pixels, broken Consent Mode v2, accidental noindex, and uncaught JS errors.',
    rows: [
      { feature: 'Alert Signal-to-Noise', tagdrift: 'Structured tag, consent & SEO diffs only', competitor: 'Noisy visual/HTML diffs on content edits' },
      { feature: 'GA4 / GTM / Meta Pixel ID Parsing', tagdrift: 'Native network & HTML parsing', competitor: 'Manual selector configuration' },
      { feature: 'Google Consent Mode v2 (gcd) Decoding', tagdrift: 'Automatic 4-signal decoding', competitor: 'No' },
      { feature: 'Pre-Consent GDPR Pixel Leak Check', tagdrift: 'Built-in', competitor: 'No' },
      { feature: 'Official MCP Server', tagdrift: 'Included', competitor: 'No' },
    ],
  },
  {
    slug: 'visualping',
    competitor: 'Visualping',
    competitorPrice: '$10–$100+/mo (visual pixel screenshots)',
    tagline: 'Catch Invisible Tag & SEO Failures That Screenshot Monitors Cannot See',
    summary:
      'A page looks 100% visually identical when GA4 stops firing, Consent Mode locks into G100, or a staging deploy leaks a <meta name="robots" content="noindex"> tag. Visualping sees nothing—TagDrift catches it immediately.',
    rows: [
      { feature: 'Detects Dropped GA4 / Meta / TikTok Pixels', tagdrift: 'Yes (live network beacons)', competitor: 'No (invisible in screenshots)' },
      { feature: 'Detects Accidental noindex / robots.txt Blocks', tagdrift: 'Yes', competitor: 'No (invisible in screenshots)' },
      { feature: 'Detects Consent Mode v2 G100 Regressions', tagdrift: 'Yes', competitor: 'No' },
      { feature: 'Detects Uncaught JS Console Errors', tagdrift: 'Yes', competitor: 'No' },
      { feature: 'Slack / Discord / Zapier / n8n Alerts', tagdrift: 'Native structured diffs', competitor: 'Screenshot diffs' },
    ],
  },
];
