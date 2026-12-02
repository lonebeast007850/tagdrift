import type { DetectedTag, SeoSnapshot } from '../types.js';

interface TagAccumulator {
  vendor: string;
  category: DetectedTag['category'];
  ids: Set<string>;
  detectedVia: Set<'html' | 'network' | 'window'>;
  events: Set<string>;
  firedBeforeConsent: boolean;
}

export class TagCollector {
  private map = new Map<string, TagAccumulator>();
  public cmpDetected = new Set<string>();
  public gcsValues = new Set<string>();
  public gcdValues = new Set<string>();
  public preConsentAdBeacons = new Set<string>();

  private ensure(vendor: string, category: DetectedTag['category']): TagAccumulator {
    let entry = this.map.get(vendor);
    if (!entry) {
      entry = {
        vendor,
        category,
        ids: new Set(),
        detectedVia: new Set(),
        events: new Set(),
        firedBeforeConsent: false,
      };
      this.map.set(vendor, entry);
    }
    return entry;
  }

  public add(
    vendor: string,
    category: DetectedTag['category'],
    via: 'html' | 'network' | 'window',
    opts?: { id?: string; event?: string; firedBeforeConsent?: boolean }
  ): void {
    const entry = this.ensure(vendor, category);
    entry.detectedVia.add(via);
    if (opts?.id) entry.ids.add(opts.id);
    if (opts?.event) entry.events.add(opts.event);
    if (opts?.firedBeforeConsent) entry.firedBeforeConsent = true;
  }

  public inspectHtml(html: string): void {
    // Google Tag Manager
    for (const m of html.matchAll(/\b(GTM-[A-Z0-9]{5,10})\b/g)) {
      this.add('Google Tag Manager', 'tag-manager', 'html', { id: m[1] });
    }
    // Google Analytics 4
    for (const m of html.matchAll(/\b(G-[A-Z0-9]{7,12})\b/g)) {
      this.add('Google Analytics 4', 'analytics', 'html', { id: m[1] });
    }
    // Google Ads
    for (const m of html.matchAll(/\b(AW-\d{8,12})\b/g)) {
      this.add('Google Ads', 'ads', 'html', { id: m[1] });
    }
    // Meta Pixel
    if (/connect\.facebook\.net|fbq\s*\(/i.test(html)) {
      const fbIds = [...html.matchAll(/fbq\s*\(\s*['"]init['"]\s*,\s*['"](\d{10,20})['"]/gi)].map((m) => m[1]);
      if (fbIds.length) {
        for (const id of fbIds) this.add('Meta Pixel', 'ads', 'html', { id });
      } else {
        this.add('Meta Pixel', 'ads', 'html');
      }
    }
    // TikTok Pixel
    if (/analytics\.tiktok\.com|ttq\.load/i.test(html)) {
      const ttIds = [...html.matchAll(/ttq\.load\s*\(\s*['"]([A-Z0-9]{10,25})['"]/gi)].map((m) => m[1]);
      if (ttIds.length) {
        for (const id of ttIds) this.add('TikTok Pixel', 'ads', 'html', { id });
      } else {
        this.add('TikTok Pixel', 'ads', 'html');
      }
    }
    // LinkedIn Insight
    if (/snap\.licdn\.com|_linkedin_partner_id/i.test(html)) {
      const liIds = [...html.matchAll(/_linkedin_partner_id\s*=\s*['"]?(\d{5,12})/gi)].map((m) => m[1]);
      if (liIds.length) {
        for (const id of liIds) this.add('LinkedIn Insight', 'ads', 'html', { id });
      } else {
        this.add('LinkedIn Insight', 'ads', 'html');
      }
    }
    // Modern analytics & commerce
    if (/plausible\.io\/js/i.test(html)) this.add('Plausible Analytics', 'analytics', 'html');
    if (/posthog\.com|posthog\.init/i.test(html)) this.add('PostHog', 'analytics', 'html');
    if (/cdn\.segment\.com\/analytics\.js/i.test(html)) this.add('Segment', 'analytics', 'html');
    if (/static\.hotjar\.com/i.test(html)) this.add('Hotjar', 'session', 'html');
    if (/clarity\.ms\/tag/i.test(html)) this.add('Microsoft Clarity', 'session', 'html');
    if (/js\.stripe\.com/i.test(html)) this.add('Stripe.js', 'commerce', 'html');
    if (/cdn\.shopify\.com|Shopify\.shop/i.test(html)) this.add('Shopify', 'commerce', 'html');

    // CMP detection in HTML
    const cmpSignatures: Array<[string, RegExp]> = [
      ['Cookiebot', /consent\.cookiebot\.com|Cookiebot/i],
      ['OneTrust', /cdn\.cookielaw\.org|OneTrust|otSDKStub/i],
      ['CookieYes', /cdn-cookieyes\.com|cookieyes/i],
      ['Usercentrics', /usercentrics\.eu|uc-main/i],
      ['Didomi', /sdk\.privacy-center\.org|didomi/i],
      ['Complianz', /complianz|cmplz/i],
      ['Termly', /app\.termly\.io/i],
      ['Osano', /cmp\.osano\.com/i],
      ['Klaro', /klaro/i],
      ['Shopify Privacy', /shopify-privacy|privacy-banner-storefront/i],
    ];
    for (const [name, regex] of cmpSignatures) {
      if (regex.test(html)) {
        this.cmpDetected.add(name);
        this.add(name, 'cmp', 'html');
      }
    }
  }

  public inspectNetworkUrl(rawUrl: string, consentAcceptedYet: boolean): void {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return;
    }
    const host = url.hostname.toLowerCase();
    const full = rawUrl.toLowerCase();

    // GA4 / Google Analytics collect beacons
    if (
      (host.includes('google-analytics.com') || host.includes('analytics.google.com') || full.includes('/g/collect')) &&
      (url.pathname.includes('/g/collect') || url.pathname.includes('/collect'))
    ) {
      const tid = url.searchParams.get('tid') ?? undefined;
      const en = url.searchParams.get('en') ?? undefined;
      const gcs = url.searchParams.get('gcs');
      const gcd = url.searchParams.get('gcd');
      if (gcs) this.gcsValues.add(gcs.toUpperCase());
      if (gcd) this.gcdValues.add(gcd.toLowerCase());
      this.add('Google Analytics 4', 'analytics', 'network', {
        id: tid,
        event: en,
        firedBeforeConsent: !consentAcceptedYet && gcs === 'G111',
      });
    }

    // Google Tag Manager
    if (host.includes('googletagmanager.com') && url.pathname.includes('gtm.js')) {
      const id = url.searchParams.get('id') ?? undefined;
      this.add('Google Tag Manager', 'tag-manager', 'network', { id });
    }
    if (host.includes('googletagmanager.com') && url.pathname.includes('gtag/js')) {
      const id = url.searchParams.get('id') ?? undefined;
      const vendor = id?.startsWith('AW-') ? 'Google Ads' : 'Google Analytics 4';
      const cat = id?.startsWith('AW-') ? 'ads' : 'analytics';
      this.add(vendor, cat, 'network', { id });
    }

    // Meta Pixel network beacon
    if (host.includes('facebook.com') && url.pathname.startsWith('/tr')) {
      const id = url.searchParams.get('id') ?? undefined;
      const ev = url.searchParams.get('ev') ?? undefined;
      const preConsent = !consentAcceptedYet;
      this.add('Meta Pixel', 'ads', 'network', { id, event: ev, firedBeforeConsent: preConsent });
      if (preConsent) {
        this.preConsentAdBeacons.add(`Meta Pixel (${ev ?? 'beacon'}) -> ${host}${url.pathname}`);
      }
    }

    // Google Ads conversion / DoubleClick
    if (host.includes('googleadservices.com') || host.includes('doubleclick.net')) {
      const gcs = url.searchParams.get('gcs');
      const gcd = url.searchParams.get('gcd');
      if (gcs) this.gcsValues.add(gcs.toUpperCase());
      if (gcd) this.gcdValues.add(gcd.toLowerCase());
      const preConsent = !consentAcceptedYet && gcs !== 'G100';
      this.add('Google Ads', 'ads', 'network', { firedBeforeConsent: preConsent });
      if (preConsent && host.includes('googleadservices.com')) {
        this.preConsentAdBeacons.add(`Google Ads -> ${host}${url.pathname}`);
      }
    }

    // TikTok Pixel beacon
    if (host.includes('analytics.tiktok.com')) {
      const preConsent = !consentAcceptedYet;
      this.add('TikTok Pixel', 'ads', 'network', { firedBeforeConsent: preConsent });
      if (preConsent) {
        this.preConsentAdBeacons.add(`TikTok Pixel -> ${host}${url.pathname}`);
      }
    }

    // LinkedIn Insight beacon
    if (host.includes('px.ads.linkedin.com')) {
      const preConsent = !consentAcceptedYet;
      this.add('LinkedIn Insight', 'ads', 'network', { firedBeforeConsent: preConsent });
      if (preConsent) {
        this.preConsentAdBeacons.add(`LinkedIn Insight -> ${host}${url.pathname}`);
      }
    }

    // Other analytics & session replay
    if (host.includes('plausible.io')) this.add('Plausible Analytics', 'analytics', 'network');
    if (host.includes('posthog.com')) this.add('PostHog', 'analytics', 'network');
    if (host.includes('clarity.ms')) this.add('Microsoft Clarity', 'session', 'network');
    if (host.includes('hotjar.com')) this.add('Hotjar', 'session', 'network');
    if (host.includes('stripe.com')) this.add('Stripe.js', 'commerce', 'network');

    // CMP network beacons
    if (host.includes('cookiebot.com')) {
      this.cmpDetected.add('Cookiebot');
      this.add('Cookiebot', 'cmp', 'network');
    } else if (host.includes('cookielaw.org') || host.includes('onetrust.com')) {
      this.cmpDetected.add('OneTrust');
      this.add('OneTrust', 'cmp', 'network');
    } else if (host.includes('cookieyes.com')) {
      this.cmpDetected.add('CookieYes');
      this.add('CookieYes', 'cmp', 'network');
    } else if (host.includes('usercentrics.eu')) {
      this.cmpDetected.add('Usercentrics');
      this.add('Usercentrics', 'cmp', 'network');
    } else if (host.includes('privacy-center.org')) {
      this.cmpDetected.add('Didomi');
      this.add('Didomi', 'cmp', 'network');
    }
  }

  public toArray(): DetectedTag[] {
    return Array.from(this.map.values()).map((acc) => ({
      vendor: acc.vendor,
      category: acc.category,
      ids: Array.from(acc.ids).slice(0, 10),
      detectedVia: Array.from(acc.detectedVia),
      events: Array.from(acc.events).slice(0, 12),
      firedBeforeConsent: acc.firedBeforeConsent || undefined,
    }));
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function extractMetaContent(html: string, attrName: 'name' | 'property', key: string): string | null {
  const regex1 = new RegExp(
    `<meta[^>]*${attrName}=["']${key}["'][^>]*content=["']([^"']*)["'][^>]*>`,
    'i'
  );
  const regex2 = new RegExp(
    `<meta[^>]*content=["']([^"']*)["'][^>]*${attrName}=["']${key}["'][^>]*>`,
    'i'
  );
  const match = html.match(regex1) ?? html.match(regex2);
  return match?.[1] ? decodeHtmlEntities(match[1]) : null;
}

export function extractSeoFromHtml(html: string): {
  seo: SeoSnapshot;
  metaRobots: string | null;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ')) : null;

  const metaDescription = extractMetaContent(html, 'name', 'description');
  const metaRobots = extractMetaContent(html, 'name', 'robots');
  const ogTitle = extractMetaContent(html, 'property', 'og:title');
  const ogDescription = extractMetaContent(html, 'property', 'og:description');
  const ogImage = extractMetaContent(html, 'property', 'og:image');
  const twitterCard = extractMetaContent(html, 'name', 'twitter:card');

  const canonicalMatch =
    html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i) ??
    html.match(/<link[^>]*href=["']([^"']+)["'][^>]*rel=["']canonical["'][^>]*>/i);
  const canonical = canonicalMatch?.[1]?.trim() ?? null;

  const h1Count = (html.match(/<h1\b[^>]*>/gi) ?? []).length;

  const structuredDataTypes = new Set<string>();
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1]);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item && typeof item === 'object') {
          if (typeof item['@type'] === 'string') structuredDataTypes.add(item['@type']);
          if (Array.isArray(item['@graph'])) {
            for (const g of item['@graph']) {
              if (g && typeof g['@type'] === 'string') structuredDataTypes.add(g['@type']);
            }
          }
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }

  return {
    metaRobots,
    seo: {
      title,
      titleLength: title?.length ?? 0,
      metaDescription,
      canonical,
      h1Count,
      ogTitle,
      ogDescription,
      ogImage,
      ogImageStatus: null,
      twitterCard,
      structuredDataTypes: Array.from(structuredDataTypes).slice(0, 10),
    },
  };
}
