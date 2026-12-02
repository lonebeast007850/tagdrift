import type { AuthUser } from '../types.js';

export function escapeHtml(input: string | number | null | undefined): string {
  const str = String(input ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface LayoutOptions {
  title: string;
  description: string;
  canonicalPath: string;
  appUrl: string;
  activeNav?: 'home' | 'gcd' | 'robots' | 'dashboard' | 'mcp' | 'login';
  currentUser?: AuthUser | null;
  noIndex?: boolean;
  jsonLd?: Record<string, unknown>;
  body: string;
  extraScripts?: string;
}

export function renderLayout(opts: LayoutOptions): string {
  const baseUrl = opts.appUrl.replace(/\/$/, '');
  const canonicalUrl = `${baseUrl}${opts.canonicalPath}`;
  const jsonLdScript = opts.jsonLd
    ? `<script type="application/ld+json">${JSON.stringify(opts.jsonLd).replace(/</g, '\\u003c')}</script>`
    : '';

  const sponsorEnabled = process.env.SPONSOR_ENABLED === 'true';
  const sponsorText = process.env.SPONSOR_TEXT || 'Sponsor TagDrift — Reach developers, Shopify owners & ad-ops teams.';
  const sponsorUrl = process.env.SPONSOR_URL || '/#community';
  const googleVerify = process.env.GOOGLE_SITE_VERIFICATION?.trim();
  const bingVerify = process.env.BING_SITE_VERIFICATION?.trim();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(opts.title)}</title>
  <meta name="description" content="${escapeHtml(opts.description)}" />
  ${googleVerify ? `<meta name="google-site-verification" content="${escapeHtml(googleVerify)}" />` : ''}
  ${bingVerify ? `<meta name="msvalidate.01" content="${escapeHtml(bingVerify)}" />` : ''}
  ${opts.noIndex ? '<meta name="robots" content="noindex, nofollow" />' : ''}
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(opts.title)}" />
  <meta property="og:description" content="${escapeHtml(opts.description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(`${baseUrl}/og-image.svg`)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(opts.title)}" />
  <meta name="twitter:description" content="${escapeHtml(opts.description)}" />
  <meta name="twitter:image" content="${escapeHtml(`${baseUrl}/og-image.svg`)}" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%236366f1'/%3E%3Cstop offset='100%25' stop-color='%233ecf8e'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='32' height='32' rx='8' fill='url(%23g)'/%3E%3Cpolyline points='26 16 21 16 18 25 13 7 10 16 6 16' fill='none' stroke='%2308090a' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  ${jsonLdScript}
  <style>
    :root {
      --bg-canvas: #08090a;
      --bg-navy: #0b0c14;
      --bg-surface: #101219;
      --bg-surface-2: #151823;
      --bg-well: #090b10;
      --border: rgba(255, 255, 255, 0.08);
      --border-hover: rgba(255, 255, 255, 0.16);
      --border-grid: rgba(201, 211, 238, 0.06);
      --text: #f7f8f8;
      --text-muted: #9ca3af;
      --text-dim: #8892a4;
      --indigo: #6366f1;
      --indigo-soft: rgba(99, 102, 241, 0.16);
      --emerald: #3ecf8e;
      --emerald-dim: rgba(62, 207, 142, 0.11);
      --emerald-border: rgba(62, 207, 142, 0.28);
      --amber: #f5a623;
      --amber-dim: rgba(245, 166, 35, 0.12);
      --amber-border: rgba(245, 166, 35, 0.3);
      --red: #ff5c5c;
      --red-dim: rgba(255, 92, 92, 0.12);
      --red-border: rgba(255, 92, 92, 0.3);
      --cyan: #38bdf8;
      --cyan-dim: rgba(56, 189, 248, 0.12);
      --cyan-border: rgba(56, 189, 248, 0.28);
      --radius: 16px;
      --radius-sm: 10px;
      --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      --font-mono: 'JetBrains Mono', 'Cascadia Code', ui-monospace, SFMono-Regular, Menlo, monospace;
    }

    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    html, body {
      margin: 0;
      padding: 0;
      background-color: var(--bg-canvas);
      color: var(--text);
      font-family: var(--font-sans);
      font-size: 15px;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      overflow-x: hidden;
    }

    body::before {
      content: '';
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: -2;
      background:
        radial-gradient(ellipse 75% 42% at 50% -8%, rgba(99, 102, 241, 0.18), transparent 68%),
        radial-gradient(ellipse 46% 28% at 72% 4%, rgba(62, 207, 142, 0.10), transparent 65%),
        radial-gradient(ellipse 40% 24% at 24% 8%, rgba(56, 189, 248, 0.08), transparent 60%);
    }
    body::after {
      content: '';
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: -1;
      opacity: 0.026;
      background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
    }

    a { color: #a5b4fc; text-decoration: none; transition: color 0.15s ease; }
    a:hover { color: var(--text); }
    code, pre, .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    code {
      font-size: 0.85em;
      padding: 2px 6px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.07);
      color: #e2e8f0;
      white-space: nowrap;
    }
    h1 code, h2 code { font-size: 0.78em; vertical-align: 0.04em; }
    pre {
      background: #07080c;
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
      overflow-x: auto;
      font-size: 0.8rem;
      line-height: 1.65;
      color: #cbd5e1;
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
    }
    pre code { padding: 0; border: none; background: transparent; white-space: pre-wrap; }

    .container {
      max-width: 1180px;
      margin: 0 auto;
      padding: 0 20px;
    }

    .arch-shell { position: relative; }
    @media (min-width: 1240px) {
      .arch-shell::before,
      .arch-shell::after {
        content: '';
        position: fixed;
        top: 0;
        bottom: 0;
        width: 1px;
        background: var(--border-grid);
        pointer-events: none;
        z-index: 0;
      }
      .arch-shell::before { left: calc(50% - 590px); }
      .arch-shell::after { right: calc(50% - 590px); }
    }

    /* Floating Glass Pill Navigation + Responsive Mobile Drawer */
    .nav-wrap {
      position: sticky;
      top: 10px;
      z-index: 60;
      padding: 0 14px;
      margin-top: 10px;
    }
    .nav-pill {
      position: relative;
      max-width: 1148px;
      margin: 0 auto;
      height: 56px;
      padding: 0 10px 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      border-radius: 16px;
      background: rgba(13, 14, 21, 0.80);
      backdrop-filter: blur(22px) saturate(140%);
      -webkit-backdrop-filter: blur(22px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.09);
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.07);
    }
    .nav-pill::before {
      content: '';
      position: absolute;
      top: -1px;
      left: 20%;
      right: 20%;
      height: 1px;
      background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.26), transparent);
      pointer-events: none;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      font-weight: 600;
      font-size: 0.98rem;
      letter-spacing: -0.02em;
      color: var(--text);
      flex-shrink: 0;
    }
    .brand:hover { color: var(--text); }
    .brand-mark {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      background: linear-gradient(140deg, #6366f1 0%, #3ecf8e 100%);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 0 22px rgba(99, 102, 241, 0.4), inset 0 1px 1px rgba(255, 255, 255, 0.45);
    }
    .nav-links {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .nav-link {
      color: var(--text-muted);
      padding: 6px 12px;
      border-radius: 9px;
      font-size: 13.5px;
      font-weight: 500;
      transition: all 0.16s ease;
      white-space: nowrap;
    }
    .nav-link:hover { color: var(--text); background: rgba(255, 255, 255, 0.05); }
    .nav-link.active { color: var(--text); background: rgba(255, 255, 255, 0.08); }
    .nav-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

    .mobile-menu-btn {
      display: none;
      align-items: center;
      justify-content: center;
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.11);
      color: var(--text);
      cursor: pointer;
    }
    .mobile-drawer {
      display: none;
      max-width: 1148px;
      margin: 8px auto 0;
      padding: 10px;
      border-radius: 16px;
      background: rgba(13, 14, 21, 0.96);
      backdrop-filter: blur(22px);
      border: 1px solid rgba(255, 255, 255, 0.11);
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.65);
    }
    .mobile-drawer.open { display: flex; flex-direction: column; gap: 4px; }
    .mobile-drawer a {
      padding: 11px 14px;
      border-radius: 10px;
      color: #e2e8f0;
      font-size: 14.5px;
      font-weight: 500;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .mobile-drawer a:hover, .mobile-drawer a.active { background: rgba(255, 255, 255, 0.07); color: #ffffff; }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      padding: 10px 18px;
      border-radius: 11px;
      font-weight: 500;
      font-size: 0.9rem;
      letter-spacing: -0.01em;
      border: 1px solid transparent;
      cursor: pointer;
      transition: all 0.18s cubic-bezier(0.22, 1, 0.36, 1);
      font-family: inherit;
      text-decoration: none;
      white-space: nowrap;
    }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; transform: none !important; }
    .btn-primary {
      background: #f7f8f8;
      color: #08090a;
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 8px 24px rgba(255, 255, 255, 0.10);
    }
    .btn-primary:hover {
      background: #ffffff;
      color: #08090a;
      transform: translateY(-1px);
      box-shadow: 0 4px 28px rgba(255, 255, 255, 0.18);
    }
    .btn-accent {
      background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%);
      color: #ffffff;
      border-color: rgba(255, 255, 255, 0.16);
      box-shadow: 0 6px 24px rgba(99, 102, 241, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.25);
    }
    .btn-accent:hover { filter: brightness(1.08); color: #ffffff; transform: translateY(-1px); }
    .btn-secondary {
      background: rgba(255, 255, 255, 0.04);
      color: #e2e8f0;
      border-color: rgba(255, 255, 255, 0.10);
      backdrop-filter: blur(12px);
    }
    .btn-secondary:hover {
      background: rgba(255, 255, 255, 0.085);
      border-color: rgba(255, 255, 255, 0.18);
      color: #ffffff;
    }
    .btn-danger {
      background: var(--red-dim);
      color: #fda4af;
      border-color: var(--red-border);
    }
    .btn-danger:hover { background: rgba(255, 92, 92, 0.2); color: #ffffff; }
    .btn-sm { padding: 7px 13px; font-size: 13px; border-radius: 9px; }

    /* Cards & Bento Grid */
    .card {
      position: relative;
      background: linear-gradient(180deg, rgba(20, 22, 32, 0.86) 0%, rgba(13, 14, 21, 0.94) 100%);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 22px;
      min-width: 0;
      transition: border-color 0.22s ease, transform 0.22s ease;
      overflow: hidden;
    }
    .card::before {
      content: '';
      position: absolute;
      top: 0;
      left: 12%;
      right: 12%;
      height: 1px;
      background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.20), transparent);
      opacity: 0.55;
      transition: opacity 0.25s ease;
      pointer-events: none;
    }
    .card:hover { border-color: var(--border-hover); }
    .card:hover::before { opacity: 1; }

    .bento-grid {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 16px;
    }
    .col-12 { grid-column: span 12; }
    .col-8 { grid-column: span 8; }
    .col-7 { grid-column: span 7; }
    .col-6 { grid-column: span 6; }
    .col-5 { grid-column: span 5; }
    .col-4 { grid-column: span 4; }

    .mockup-lift { transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1); }
    .card:hover .mockup-lift { transform: translateY(-5px); }
    .fade-bottom {
      -webkit-mask-image: linear-gradient(to bottom, #000 72%, transparent 100%);
      mask-image: linear-gradient(to bottom, #000 72%, transparent 100%);
    }

    /* Typography helpers */
    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--text-muted);
      margin-bottom: 12px;
    }
    .eyebrow-dot {
      width: 6px;
      height: 6px;
      flex-shrink: 0;
      border-radius: 999px;
      background: var(--emerald);
      box-shadow: 0 0 10px var(--emerald);
    }
    .hero-title {
      font-size: clamp(2.1rem, 5.4vw, 4.1rem);
      font-weight: 600;
      line-height: 1.05;
      letter-spacing: -0.036em;
      text-wrap: balance;
      margin: 18px auto 16px;
      max-width: 820px;
      background: linear-gradient(180deg, #ffffff 15%, rgba(255, 255, 255, 0.68) 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    .two-tone-h2 {
      font-size: clamp(1.55rem, 3vw, 2.35rem);
      font-weight: 600;
      line-height: 1.15;
      letter-spacing: -0.03em;
      margin: 0 0 14px;
      color: var(--text);
    }
    .two-tone-h2 span { color: var(--text-muted); font-weight: 500; }

    /* Pills */
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 500;
      font-family: var(--font-mono);
      letter-spacing: 0.02em;
      border: 1px solid rgba(255, 255, 255, 0.10);
      background: rgba(255, 255, 255, 0.04);
      color: #cbd5e1;
      max-width: 100%;
    }
    .pill-critical { background: var(--red-dim); color: #ff8a8a; border-color: var(--red-border); }
    .pill-warning { background: var(--amber-dim); color: #fbc66c; border-color: var(--amber-border); }
    .pill-pass { background: var(--emerald-dim); color: #6ee7b7; border-color: var(--emerald-border); }
    .pill-info { background: var(--cyan-dim); color: #7dd3fc; border-color: var(--cyan-border); }
    .pill-indigo { background: var(--indigo-soft); color: #c7d2fe; border-color: rgba(99, 102, 241, 0.35); }

    @keyframes pulseDot {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.85); }
    }
    .pulse-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--emerald);
      box-shadow: 0 0 12px var(--emerald);
      display: inline-block;
      flex-shrink: 0;
      animation: pulseDot 2.2s ease-in-out infinite;
    }

    /* Command-Bar Hero Scanner */
    .command-bar {
      position: relative;
      max-width: 720px;
      margin: 0 auto;
      padding: 7px;
      border-radius: 16px;
      background: rgba(15, 17, 25, 0.9);
      backdrop-filter: blur(20px);
      border: 1px solid rgba(255, 255, 255, 0.13);
      box-shadow:
        0 0 0 1px rgba(99, 102, 241, 0.10),
        0 24px 64px rgba(0, 0, 0, 0.65),
        inset 0 1px 0 rgba(255, 255, 255, 0.08);
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .command-bar:focus-within {
      border-color: rgba(99, 102, 241, 0.55);
      box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.16), 0 24px 64px rgba(0, 0, 0, 0.7);
    }
    .command-input-wrap {
      flex: 1 1 240px;
      display: flex;
      align-items: center;
      gap: 10px;
      padding-left: 10px;
      min-width: 0;
    }
    .command-bar input {
      width: 100%;
      min-width: 0;
      border: none;
      background: transparent;
      color: var(--text);
      font-size: 0.98rem;
      font-family: var(--font-sans);
      padding: 10px 0;
      outline: none;
    }
    .command-bar input::placeholder { color: #646b78; }
    .command-bar select {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 10px;
      color: #cbd5e1;
      padding: 9px 12px;
      font-size: 13px;
      font-family: inherit;
      outline: none;
      cursor: pointer;
    }
    .kbd {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--text-muted);
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.05);
      border-radius: 6px;
      padding: 2px 7px;
      cursor: pointer;
      transition: background 0.15s, color 0.15s;
    }
    .kbd:hover { background: rgba(255, 255, 255, 0.12); color: #ffffff; }

    /* Hero Preview Frame */
    .preview-frame {
      position: relative;
      margin: 40px auto 0;
      max-width: 1040px;
      border-radius: 18px;
      background: #0c0e14;
      border: 1px solid rgba(255, 255, 255, 0.10);
      box-shadow: 0 34px 90px rgba(0, 0, 0, 0.72), 0 0 120px rgba(99, 102, 241, 0.11);
      overflow: hidden;
      text-align: left;
    }
    .preview-chrome {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 11px 16px;
      background: rgba(255, 255, 255, 0.025);
      border-bottom: 1px solid var(--border);
      font-size: 12px;
      color: var(--text-muted);
      gap: 10px;
    }
    .chrome-dots { display: flex; gap: 6px; }
    .chrome-dots span { width: 10px; height: 10px; border-radius: 999px; background: rgba(255, 255, 255, 0.14); }
    .preview-body { display: grid; grid-template-columns: 230px 1fr; min-height: 290px; }
    .preview-rail { border-right: 1px solid var(--border); padding: 14px; background: rgba(255, 255, 255, 0.012); }
    .rail-item {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 8px 10px; border-radius: 9px; font-size: 12.5px; color: var(--text-muted);
      margin-bottom: 4px; cursor: pointer; transition: background 0.15s;
    }
    .rail-item:hover, .rail-item.active { background: rgba(255, 255, 255, 0.055); color: var(--text); }
    .preview-main { padding: 18px 20px; display: grid; grid-template-columns: 1.05fr 1fr; gap: 16px; }

    /* Monitor Cards & Inline Edit Panel (Mobile-First Dashboard) */
    .monitor-card {
      background: #0b0d14;
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px 18px;
      margin-bottom: 12px;
      transition: border-color 0.2s;
    }
    .monitor-card:hover { border-color: var(--border-hover); }
    .monitor-card.paused { opacity: 0.72; }
    .monitor-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      flex-wrap: wrap;
    }
    .monitor-actions {
      display: flex;
      gap: 7px;
      flex-wrap: wrap;
      margin-top: 14px;
      padding-top: 12px;
      border-top: 1px solid var(--border);
    }
    .edit-panel {
      display: none;
      margin-top: 12px;
      padding: 14px;
      border-radius: 11px;
      background: #07090e;
      border: 1px solid rgba(99, 102, 241, 0.28);
    }
    .edit-panel.open { display: block; }

    /* Details / Accordion */
    details.accordion {
      background: rgba(255, 255, 255, 0.02);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px 18px;
    }
    details.accordion summary {
      cursor: pointer;
      font-weight: 500;
      font-size: 14px;
      color: var(--text-muted);
      list-style: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    details.accordion summary::-webkit-details-marker { display: none; }
    details.accordion[open] summary { color: var(--text); margin-bottom: 12px; }

    /* Forms, Tables, Grids */
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
    .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }

    .input, .select {
      width: 100%;
      background: #090b10;
      color: var(--text);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 10px;
      padding: 10px 13px;
      font-size: 0.92rem;
      font-family: inherit;
      outline: none;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .input:focus, .select:focus {
      border-color: var(--indigo);
      box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.18);
    }
    .label { display: block; font-size: 12px; font-weight: 500; color: var(--text-muted); margin-bottom: 6px; }
    .muted { color: var(--text-muted); }
    .dim { color: var(--text-dim); }
    .table-wrap {
      display: block;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      width: 100%;
      max-width: 100%;
    }
    .truncate-text {
      display: inline-block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      vertical-align: bottom;
      min-width: 0;
    }
    .acc-close-label { display: none; }
    details.accordion[open] .acc-open-label { display: none; }
    details.accordion[open] .acc-close-label { display: inline; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    th, td { padding: 11px 12px; text-align: left; border-bottom: 1px solid var(--border); vertical-align: top; }
    th {
      color: var(--text-dim);
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    tr:last-child td, tr:last-child th { border-bottom: none; }
    .kv-table { width: 100%; table-layout: fixed; }
    .kv-table th { width: 38%; word-break: break-word; }
    .kv-table td { width: 62%; word-break: break-word; }

    .section { padding: 52px 0; }
    .section-divider { border-top: 1px solid var(--border-grid); }

    .status-banner {
      margin-top: 14px;
      padding: 12px 16px;
      border-radius: 12px;
      font-size: 0.88rem;
      display: none;
      text-align: left;
    }
    .status-banner.show { display: block; }
    .status-banner.loading { background: rgba(99, 102, 241, 0.12); border: 1px solid rgba(99, 102, 241, 0.35); color: #c7d2fe; }
    .status-banner.error { background: var(--red-dim); border: 1px solid var(--red-border); color: #fecaca; }
    .status-banner.ok { background: var(--emerald-dim); border: 1px solid var(--emerald-border); color: #a7f3d0; }

    .sponsor-bar {
      max-width: 1148px;
      margin: 12px auto 0;
      padding: 8px 16px;
      border-radius: 12px;
      background: rgba(99, 102, 241, 0.08);
      border: 1px solid rgba(99, 102, 241, 0.22);
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12.5px;
      color: #c7d2fe;
    }

    /* Footer */
    .footer {
      margin-top: 64px;
      border-top: 1px solid var(--border);
      padding: 44px 0 36px;
      color: var(--text-muted);
      font-size: 13.5px;
    }
    .footer-cols { display: grid; grid-template-columns: 1.6fr 1fr 1fr 1fr; gap: 28px; margin-bottom: 32px; }
    .footer ul { list-style: none; padding: 0; margin: 10px 0 0; }
    .footer li { margin: 7px 0; }
    .footer a { color: var(--text-muted); }
    .footer a:hover { color: var(--text); }
    .footer-bottom {
      padding-top: 20px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      flex-wrap: wrap;
      font-size: 12.5px;
    }

    @media (min-width: 901px) {
      .mobile-drawer { display: none !important; }
    }
    @media (max-width: 900px) {
      .col-8, .col-7, .col-6, .col-5, .col-4 { grid-column: span 12; }
      .grid-2, .grid-3, .grid-4 { grid-template-columns: 1fr; }
      .preview-body, .preview-main { grid-template-columns: 1fr; }
      .preview-rail { border-right: none; border-bottom: 1px solid var(--border); }
      .nav-links, .nav-actions-desktop { display: none !important; }
      .mobile-menu-btn { display: inline-flex; }
      .footer-cols { grid-template-columns: 1fr 1fr; }
    }
    @media (max-width: 640px) {
      .container { padding: 0 14px; }
      .card { padding: 16px; }
      .kbd { display: none !important; }
      .command-bar { padding: 8px; }
      .command-bar select, .command-bar button[type="submit"] { width: 100%; }
      .footer-cols { grid-template-columns: 1fr; }
    }
    @media print {
      .nav-wrap, .footer, .no-print, .sponsor-bar { display: none !important; }
      html, body { background: #ffffff !important; color: #0f172a !important; }
      body::before, body::after, .arch-shell::before, .arch-shell::after { display: none !important; }
      .card, .monitor-card, pre, code {
        background: #ffffff !important;
        color: #0f172a !important;
        border: 1px solid #cbd5e1 !important;
        box-shadow: none !important;
        break-inside: avoid;
      }
      .card [style*="background"] { background: #f8fafc !important; color: #0f172a !important; }
      .card [style*="color"] { color: #0f172a !important; }
      .muted, .dim { color: #475569 !important; }
      .pill { background: #f1f5f9 !important; color: #0f172a !important; border: 1px solid #94a3b8 !important; }
      .pill-critical { background: #fee2e2 !important; color: #991b1b !important; border-color: #ef4444 !important; }
      .pill-warning { background: #fef3c7 !important; color: #92400e !important; border-color: #f59e0b !important; }
      .pill-pass { background: #dcfce7 !important; color: #166534 !important; border-color: #22c55e !important; }
    }
  </style>
</head>
<body>
  <div class="arch-shell">
    <div class="nav-wrap">
      <header class="nav-pill">
        <a href="/" class="brand">
          <span class="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#08090a" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
            </svg>
          </span>
          <span>TagDrift</span>
          <span class="pill pill-pass" style="padding:2px 7px;font-size:10px;">FREE</span>
        </a>

        <nav class="nav-links" aria-label="Main navigation">
          <a href="/" class="nav-link ${opts.activeNav === 'home' ? 'active' : ''}">Scanner</a>
          <a href="/tools/gcd-decoder" class="nav-link ${opts.activeNav === 'gcd' ? 'active' : ''}">GCD Decoder</a>
          <a href="/tools/robots-checker" class="nav-link ${opts.activeNav === 'robots' ? 'active' : ''}">Robots Checker</a>
          <a href="/#mcp" class="nav-link ${opts.activeNav === 'mcp' ? 'active' : ''}">MCP</a>
          <a href="/dashboard" class="nav-link ${opts.activeNav === 'dashboard' ? 'active' : ''}">Dashboard</a>
        </nav>

        <div class="nav-actions">
          ${
            opts.currentUser
              ? `<a href="/dashboard" class="pill pill-pass nav-actions-desktop" style="max-width:210px;" title="Signed in as ${escapeHtml(opts.currentUser.email)}"><span class="eyebrow-dot"></span><span class="truncate-text" style="max-width:170px;">${escapeHtml(opts.currentUser.email)}</span></a>
                 <form method="POST" action="/api/auth/logout" class="nav-actions-desktop" style="margin:0;">
                   <button type="submit" class="btn btn-secondary btn-sm">Sign out</button>
                 </form>`
              : `<a href="/login" class="btn btn-secondary btn-sm nav-actions-desktop">Sign in</a>
                 <a href="/dashboard" class="btn btn-primary btn-sm nav-actions-desktop">Free Monitors →</a>`
          }
          <button id="mobileMenuBtn" type="button" class="mobile-menu-btn" aria-label="Toggle navigation menu" aria-expanded="false">
            <svg id="menuIconOpen" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <line x1="4" y1="7" x2="20" y2="7"></line>
              <line x1="4" y1="12" x2="20" y2="12"></line>
              <line x1="4" y1="17" x2="20" y2="17"></line>
            </svg>
            <svg id="menuIconClose" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="display:none;">
              <line x1="6" y1="6" x2="18" y2="18"></line>
              <line x1="18" y1="6" x2="6" y2="18"></line>
            </svg>
          </button>
        </div>
      </header>

      <nav id="mobileDrawer" class="mobile-drawer" aria-label="Mobile navigation">
        <a href="/" class="${opts.activeNav === 'home' ? 'active' : ''}"><span>Site Scanner</span><span class="dim">→</span></a>
        <a href="/tools/gcd-decoder" class="${opts.activeNav === 'gcd' ? 'active' : ''}"><span>Consent Mode GCD Decoder</span><span class="dim">→</span></a>
        <a href="/tools/robots-checker" class="${opts.activeNav === 'robots' ? 'active' : ''}"><span>robots.txt &amp; noindex Checker</span><span class="dim">→</span></a>
        <a href="/#mcp"><span>MCP Server</span><span class="dim">→</span></a>
        <a href="/dashboard" class="${opts.activeNav === 'dashboard' ? 'active' : ''}" style="background:rgba(99,102,241,0.16);color:#ffffff;margin-top:4px;"><span>Free Monitors Dashboard</span><span>→</span></a>
        ${
          opts.currentUser
            ? `<div style="padding:10px 14px;border-top:1px solid var(--border);margin-top:6px;display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0;">
                 <span style="display:inline-flex;align-items:center;gap:7px;min-width:0;flex:1;" title="${escapeHtml(opts.currentUser.email)}"><span class="eyebrow-dot"></span><span class="mono truncate-text" style="font-size:12px;color:#a7f3d0;max-width:100%;">${escapeHtml(opts.currentUser.email)}</span></span>
                 <form method="POST" action="/api/auth/logout" style="margin:0;flex-shrink:0;"><button type="submit" class="btn btn-secondary btn-sm">Sign out</button></form>
               </div>`
            : `<a href="/login" class="${opts.activeNav === 'login' ? 'active' : ''}" style="border-top:1px solid var(--border);margin-top:4px;"><span>Sign in with Email</span><span class="dim">→</span></a>`
        }
      </nav>
    </div>

    ${
      sponsorEnabled
        ? `<div class="container"><div class="sponsor-bar"><span><strong style="color:#fff;">Sponsored</strong> · ${escapeHtml(sponsorText)}</span><a href="${escapeHtml(sponsorUrl)}" style="color:#fff;font-weight:500;">Learn more →</a></div></div>`
        : ''
    }

    <main>
      ${opts.body}
    </main>

    <footer class="footer">
      <div class="container">
        <div class="footer-cols">
          <div>
            <a href="/" class="brand" style="margin-bottom:10px;">
              <span class="brand-mark" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#08090a" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                </svg>
              </span>
              <span>TagDrift</span>
            </a>
            <p class="muted" style="margin:8px 0 14px;max-width:300px;font-size:13px;">
              Free tracking pixel, Google Consent Mode v2, and silent SEO drift monitor built for developers, Shopify stores, and marketing teams.
            </p>
            <div class="dim mono" style="font-size:11.5px;">
              <a href="/llms.txt">llms.txt</a> · <a href="/sitemap.xml">sitemap.xml</a> · <a href="/api/health">status</a>
            </div>
          </div>
          <div>
            <strong style="color:var(--text);font-size:13px;">Free Utilities</strong>
            <ul>
              <li><a href="/">Instant Site Tag Audit</a></li>
              <li><a href="/tools/gcd-decoder">Consent Mode v2 Decoder</a></li>
              <li><a href="/tools/robots-checker">robots.txt &amp; noindex Checker</a></li>
              <li><a href="/dashboard">Recurring Drift Monitors</a></li>
            </ul>
          </div>
          <div>
            <strong style="color:var(--text);font-size:13px;">Integrations</strong>
            <ul>
              <li><a href="/integrations/shopify">Shopify Pixel Monitor</a></li>
              <li><a href="/integrations/google-tag-manager">Google Tag Manager</a></li>
              <li><a href="/integrations/nextjs">Next.js Deploy Guard</a></li>
              <li><a href="/integrations/n8n">n8n Webhooks &amp; MCP</a></li>
              <li><a href="/integrations/slack">Slack &amp; Discord Alerts</a></li>
            </ul>
          </div>
          <div>
            <strong style="color:var(--text);font-size:13px;">Compare</strong>
            <ul>
              <li><a href="/compare/observepoint">vs ObservePoint</a></li>
              <li><a href="/compare/tag-inspector">vs Tag Inspector</a></li>
              <li><a href="/compare/hexowatch">vs Hexowatch</a></li>
              <li><a href="/compare/visualping">vs Visualping</a></li>
            </ul>
          </div>
        </div>

        <div class="footer-bottom">
          <div style="display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;background:rgba(62,207,142,0.08);border:1px solid rgba(62,207,142,0.22);color:#a7f3d0;font-size:12px;">
            <span class="pulse-dot"></span>
            All TagDrift scanners operational
          </div>
          <div class="dim" style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
            <span>Technical diagnostics only — not legal/GDPR advice.</span>
            <span>·</span>
            <a href="/privacy">Privacy Policy</a>
            <a href="/terms">Terms of Service</a>
          </div>
        </div>
      </div>
    </footer>
  </div>

  <script>
    window.tdEsc = function (val) {
      return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    };
    (function () {
      const btn = document.getElementById('mobileMenuBtn');
      const drawer = document.getElementById('mobileDrawer');
      const iconOpen = document.getElementById('menuIconOpen');
      const iconClose = document.getElementById('menuIconClose');
      btn?.addEventListener('click', () => {
        const isOpen = drawer.classList.toggle('open');
        btn.setAttribute('aria-expanded', String(isOpen));
        iconOpen.style.display = isOpen ? 'none' : 'block';
        iconClose.style.display = isOpen ? 'block' : 'none';
      });
    })();
  </script>
  ${opts.extraScripts ?? ''}
</body>
</html>`;
}
