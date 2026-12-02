import type { ConsentSignalState, DecodedConsentMode } from '../types.js';

/**
 * Google Consent Mode v2 `gcd` parameter character table.
 * Each parameter (ad_storage, analytics_storage, ad_user_data, ad_personalization)
 * is encoded by a single lowercase letter representing BOTH default and update states:
 *   l = default: not_set,  update: none
 *   m = default: not_set,  update: denied
 *   n = default: not_set,  update: granted
 *   p = default: denied,   update: none
 *   q = default: denied,   update: denied
 *   r = default: denied,   update: granted
 *   t = default: granted,  update: none
 *   u = default: granted,  update: denied
 *   v = default: granted,  update: granted
 */
const GCD_LETTER_MAP: Record<string, Omit<ConsentSignalState, 'code'>> = {
  l: {
    defaultState: 'not_set',
    updateState: 'none',
    effectiveState: 'not_set',
    summary: 'Not configured (no default, no update)',
  },
  m: {
    defaultState: 'not_set',
    updateState: 'denied',
    effectiveState: 'denied',
    summary: 'No default set; updated to DENIED',
  },
  n: {
    defaultState: 'not_set',
    updateState: 'granted',
    effectiveState: 'granted',
    summary: 'No default set; updated to GRANTED',
  },
  p: {
    defaultState: 'denied',
    updateState: 'none',
    effectiveState: 'denied',
    summary: 'Default DENIED; no update signal received',
  },
  q: {
    defaultState: 'denied',
    updateState: 'denied',
    effectiveState: 'denied',
    summary: 'Default DENIED; explicitly updated to DENIED',
  },
  r: {
    defaultState: 'denied',
    updateState: 'granted',
    effectiveState: 'granted',
    summary: 'Default DENIED; updated to GRANTED (ideal GDPR Accept)',
  },
  t: {
    defaultState: 'granted',
    updateState: 'none',
    effectiveState: 'granted',
    summary: 'Default GRANTED; no update signal',
  },
  u: {
    defaultState: 'granted',
    updateState: 'denied',
    effectiveState: 'denied',
    summary: 'Default GRANTED; later revoked to DENIED',
  },
  v: {
    defaultState: 'granted',
    updateState: 'granted',
    effectiveState: 'granted',
    summary: 'Default GRANTED; updated to GRANTED',
  },
};

function decodeGcdChar(ch: string | undefined): ConsentSignalState {
  const code = (ch ?? '').toLowerCase();
  const mapped = GCD_LETTER_MAP[code];
  if (mapped) {
    return { code, ...mapped };
  }
  return {
    code: code || '?',
    defaultState: 'unknown',
    updateState: 'unknown',
    effectiveState: 'unknown',
    summary: `Unrecognized gcd code "${code || '?'}"`,
  };
}

function makeSimpleState(granted: boolean | null, label: string): ConsentSignalState {
  if (granted === null) {
    return {
      code: '-',
      defaultState: 'not_set',
      updateState: 'none',
      effectiveState: 'not_set',
      summary: `${label} not present in gcs (requires Consent Mode v2 gcd)`,
    };
  }
  return {
    code: granted ? '1' : '0',
    defaultState: granted ? 'granted' : 'denied',
    updateState: 'none',
    effectiveState: granted ? 'granted' : 'denied',
    summary: granted ? 'GRANTED (via gcs)' : 'DENIED (via gcs)',
  };
}

export function extractConsentParamsFromInput(input: string): { gcd?: string; gcs?: string } {
  const trimmed = input.trim();
  if (!trimmed) return {};

  // Check if user pasted a full GA4 collect URL or query string
  let gcd: string | undefined;
  let gcs: string | undefined;

  if (trimmed.includes('=') || trimmed.includes('?') || trimmed.startsWith('http')) {
    try {
      const urlObj = trimmed.startsWith('http')
        ? new URL(trimmed)
        : new URL(`https://example.com/?${trimmed.replace(/^\?/, '')}`);
      gcd = urlObj.searchParams.get('gcd') ?? undefined;
      gcs = urlObj.searchParams.get('gcs') ?? undefined;
    } catch {
      const gcdMatch = trimmed.match(/(?:^|[?&])gcd=([0-9a-zA-Z]+)/i);
      const gcsMatch = trimmed.match(/(?:^|[?&])gcs=(G1[01]{2})/i);
      gcd = gcdMatch?.[1];
      gcs = gcsMatch?.[1];
    }
    if (gcd || gcs) return { gcd, gcs };
  }

  // Direct parameter value
  if (/^G1[01-]{2}$/i.test(trimmed)) {
    return { gcs: trimmed.toUpperCase() };
  }
  if (/^\d{2}[a-z]\d[a-z]\d[a-z]\d[a-z]\d([a-z0-9]{0,4})$/i.test(trimmed)) {
    return { gcd: trimmed.toLowerCase() };
  }

  // Fallback regex scan inside arbitrary pasted snippet
  const gcdScan = trimmed.match(/\b(\d{2}[a-z]\d[a-z]\d[a-z]\d[a-z]\d[a-z0-9]{0,4})\b/i);
  const gcsScan = trimmed.match(/\b(G1[01-]{2})\b/i);
  return {
    gcd: gcdScan?.[1]?.toLowerCase(),
    gcs: gcsScan?.[1]?.toUpperCase(),
  };
}

export function decodeConsentMode(params: { gcd?: string | null; gcs?: string | null }): DecodedConsentMode {
  const rawGcd = params.gcd?.trim() || undefined;
  const rawGcs = params.gcs?.trim()?.toUpperCase() || undefined;
  const warnings: string[] = [];

  // Parse gcd (Consent Mode v2) supporting both 10-char (13r3r3r3r5) and extended 12-char (13l3l3l3l5l1) formats
  const gcdMatch = rawGcd?.match(/^(\d{2})([a-z])\d([a-z])\d([a-z])\d([a-z])(\d)([a-z0-9]{0,4})$/i);

  if (gcdMatch) {
    const [, version, adChar, analyticsChar, adUserChar, adPersChar, tailDigit, extSuffix] = gcdMatch;
    const ad_storage = decodeGcdChar(adChar);
    const analytics_storage = decodeGcdChar(analyticsChar);
    const ad_user_data = decodeGcdChar(adUserChar);
    const ad_personalization = decodeGcdChar(adPersChar);

    const allStates = [ad_storage, analytics_storage, ad_user_data, ad_personalization];
    const allUnconfigured = allStates.every((s) => s.code === 'l');
    const allGranted = allStates.every((s) => s.effectiveState === 'granted');
    const allDenied = allStates.every((s) => s.effectiveState === 'denied');
    const anyDefaultGranted = allStates.some((s) => s.defaultState === 'granted');
    const anyMissingV2 =
      (ad_storage.code !== 'l' || analytics_storage.code !== 'l') &&
      (ad_user_data.code === 'l' || ad_personalization.code === 'l');

    if (anyMissingV2) {
      warnings.push(
        'Consent Mode v2 incomplete: ad_user_data or ad_personalization is "l" (not configured). Google Ads remarketing and EU conversion attribution require all 4 signals.'
      );
    }
    if (anyDefaultGranted) {
      warnings.push(
        'One or more signals default to GRANTED before consent (codes t/u/v). For EEA/UK traffic this may violate GDPR/DMA unless geo-scoped outside Europe.'
      );
    }
    if (allStates.every((s) => s.code === 'p')) {
      warnings.push(
        'All signals are "p" (Default DENIED with NO update). Normal before banner click, but if this persists after clicking "Accept All", your CMP is failing to call gtag("consent", "update") and burning Google Ads conversions.'
      );
    }
    if (rawGcs === 'G100') {
      warnings.push('Associated gcs=G100 confirms both ad_storage and analytics_storage are DENIED on this hit.');
    }

    let verdict: DecodedConsentMode['verdict'] = 'partial_or_leaking';
    let headline = 'Mixed or partial Consent Mode v2 state';
    let explanation = 'Some consent parameters are granted while others remain denied or unset.';

    if (allUnconfigured) {
      verdict = 'unconfigured';
      headline = 'Consent Mode v2 Not Configured (all "l")';
      explanation =
        'GA4 is firing without any gtag("consent", "default") setup. In EEA/UK markets, Google Ads audience building and conversion modeling may be degraded.';
    } else if (allGranted && !anyDefaultGranted) {
      verdict = 'healthy_granted';
      headline = 'Healthy Post-Consent Granted State';
      explanation =
        'All 4 Consent Mode v2 signals defaulted to denied and cleanly updated to granted after consent.';
    } else if (allGranted && anyDefaultGranted) {
      verdict = 'partial_or_leaking';
      headline = 'All Granted — Defaulted Granted Before Consent';
      explanation =
        'All 4 signals are granted, with defaults set to granted. Acceptable for non-EEA traffic, risky for EU/UK compliance if shown to EU visitors.';
    } else if (allDenied) {
      verdict = 'healthy_denied_pre_consent';
      headline = 'All 4 Signals Denied (Pre-Consent or Rejected)';
      explanation =
        'Consent Mode v2 is blocking cookies/identifiers on this hit (cookieless pings). Verify it transitions to "r" (granted) after clicking Accept All.';
    }

    const regionHint =
      tailDigit === '5'
        ? `Tail "5"${extSuffix ? ` (ext "${extSuffix}")` : ''} typically indicates CMP / EEA consent context active.`
        : `Tail digit "${tailDigit}"${extSuffix ? ` (ext "${extSuffix}")` : ''} (format prefix ${version}).`;

    return {
      rawGcs,
      rawGcd,
      version: `v2 (prefix ${version})`,
      isValid: true,
      ad_storage,
      analytics_storage,
      ad_user_data,
      ad_personalization,
      regionHint,
      verdict,
      headline,
      explanation,
      warnings,
    };
  }

  // Fallback: gcs only (G100 / G101 / G110 / G111 / G1--)
  if (rawGcs && /^G1[01-]{2}$/.test(rawGcs)) {
    if (rawGcs === 'G1--') {
      return {
        rawGcs,
        rawGcd,
        version: 'v1/gcs',
        isValid: true,
        ad_storage: makeSimpleState(null, 'ad_storage'),
        analytics_storage: makeSimpleState(null, 'analytics_storage'),
        ad_user_data: makeSimpleState(null, 'ad_user_data'),
        ad_personalization: makeSimpleState(null, 'ad_personalization'),
        verdict: 'unconfigured',
        headline: 'G1-- — Consent Mode Not Set',
        explanation: 'GA4 sent gcs=G1--, meaning neither ad_storage nor analytics_storage consent defaults were configured on this hit.',
        warnings: ['Configure gtag("consent", "default", ...) before GTM/GA4 loads if serving EU/UK visitors.'],
      };
    }
    const adGranted = rawGcs[2] === '1';
    const analyticsGranted = rawGcs[3] === '1';

    warnings.push('Only legacy gcs parameter provided. Inspect the gcd parameter in GA4 network requests for full Consent Mode v2 (ad_user_data & ad_personalization).');
    if (rawGcs === 'G100') {
      warnings.push('G100 means both ad_storage and analytics_storage are DENIED. If observed after clicking Accept All, conversions are silently dropped.');
    }

    return {
      rawGcs,
      rawGcd,
      version: 'v1/gcs',
      isValid: true,
      ad_storage: makeSimpleState(adGranted, 'ad_storage'),
      analytics_storage: makeSimpleState(analyticsGranted, 'analytics_storage'),
      ad_user_data: makeSimpleState(null, 'ad_user_data'),
      ad_personalization: makeSimpleState(null, 'ad_personalization'),
      verdict:
        adGranted && analyticsGranted
          ? 'healthy_granted'
          : !adGranted && !analyticsGranted
            ? 'healthy_denied_pre_consent'
            : 'partial_or_leaking',
      headline:
        rawGcs === 'G111'
          ? 'G111 — Ads & Analytics Granted'
          : rawGcs === 'G100'
            ? 'G100 — Ads & Analytics Denied'
            : rawGcs === 'G101'
              ? 'G101 — Analytics Granted, Ads Denied'
              : 'G110 — Ads Granted, Analytics Denied',
      explanation: `Legacy gcs=${rawGcs} indicates ad_storage=${adGranted ? 'granted' : 'denied'} and analytics_storage=${analyticsGranted ? 'granted' : 'denied'}.`,
      warnings,
    };
  }

  return {
    rawGcs,
    rawGcd,
    isValid: false,
    ad_storage: decodeGcdChar('?'),
    analytics_storage: decodeGcdChar('?'),
    ad_user_data: decodeGcdChar('?'),
    ad_personalization: decodeGcdChar('?'),
    verdict: 'invalid',
    headline: 'Invalid or Missing gcd / gcs Parameter',
    explanation:
      'Expected a Google Consent Mode v2 gcd string (e.g. 13p3p3p3p5 or 13r3r3r3r5), a gcs code (G100–G111), or a full GA4 /g/collect URL.',
    warnings: ['Paste a GA4 /g/collect request URL or a raw gcd/gcs string to decode.'],
  };
}
