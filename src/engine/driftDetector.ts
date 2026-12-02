import crypto from 'node:crypto';
import type { AuditReport, DriftChange } from '../types.js';

export function detectDrift(previous: AuditReport, current: AuditReport): DriftChange[] {
  const changes: DriftChange[] = [];

  // 1. Availability regression
  if ((previous.httpStatus ?? 200) < 400 && (current.httpStatus === null || current.httpStatus >= 400)) {
    changes.push({
      id: 'drift-http-down',
      severity: 'critical',
      category: 'availability',
      title: 'Page became unreachable or returned HTTP error',
      previousValue: `HTTP ${previous.httpStatus ?? 200}`,
      currentValue: `HTTP ${current.httpStatus ?? 'Network error'}`,
      impact: 'Paid ad clicks and organic visitors are landing on an error page.',
    });
  }

  // 2. robots.txt root block regression
  if (!previous.robots.blocksGooglebot && current.robots.blocksGooglebot) {
    changes.push({
      id: 'drift-robots-block',
      severity: 'critical',
      category: 'seo',
      title: 'robots.txt started blocking Googlebot at "/"',
      previousValue: 'Googlebot allowed',
      currentValue: current.robots.disallowedRootPaths.join('; ') || 'Disallow: /',
      impact: 'Organic indexing and ad quality crawls will drop rapidly.',
    });
  }

  // 3. meta robots / X-Robots-Tag noindex regression
  if (!previous.robots.isNoindex && current.robots.isNoindex) {
    changes.push({
      id: 'drift-noindex-leak',
      severity: 'critical',
      category: 'seo',
      title: 'Accidental "noindex" directive appeared in production',
      previousValue: previous.robots.metaRobots ?? 'index, follow',
      currentValue: current.robots.metaRobots ?? current.robots.xRobotsTag ?? 'noindex',
      impact: 'Google will de-index this revenue page within days unless reverted.',
    });
  }

  // 4. Dropped tracking/analytics tags or changed tag IDs
  const prevTagMap = new Map(previous.tags.map((t) => [t.vendor, t]));
  const currTagMap = new Map(current.tags.map((t) => [t.vendor, t]));

  for (const [vendor, prevTag] of prevTagMap.entries()) {
    const currTag = currTagMap.get(vendor);
    if (!currTag) {
      changes.push({
        id: `drift-tag-removed-${vendor.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        severity: prevTag.category === 'analytics' || prevTag.category === 'ads' || prevTag.category === 'tag-manager' ? 'critical' : 'warning',
        category: 'tracking',
        title: `${vendor} disappeared from page`,
        previousValue: prevTag.ids.length ? `${vendor} (${prevTag.ids.join(', ')})` : vendor,
        currentValue: 'Not detected',
        impact: 'Conversion tracking, attribution, or analytics reporting may be silently blind.',
      });
    } else if (prevTag.ids.length > 0) {
      const missingIds = prevTag.ids.filter((id) => !currTag.ids.includes(id));
      if (missingIds.length > 0) {
        changes.push({
          id: `drift-tag-id-changed-${vendor.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          severity: 'critical',
          category: 'tracking',
          title: `${vendor} ID changed or dropped`,
          previousValue: prevTag.ids.join(', '),
          currentValue: currTag.ids.join(', ') || 'None',
          impact: `Missing container/pixel ID(s): ${missingIds.join(', ')}.`,
        });
      }
    }
  }

  // 5. Consent Mode v2 regression
  const prevVerdict = previous.consentMode.decoded?.verdict;
  const currVerdict = current.consentMode.decoded?.verdict;
  if (
    prevVerdict === 'healthy_granted' &&
    currVerdict &&
    currVerdict !== 'healthy_granted'
  ) {
    changes.push({
      id: 'drift-consent-regression',
      severity: 'critical',
      category: 'consent',
      title: 'Google Consent Mode v2 regressed from granted state',
      previousValue: `${previous.consentMode.decoded?.rawGcd ?? previous.consentMode.decoded?.rawGcs ?? prevVerdict}`,
      currentValue: `${current.consentMode.decoded?.rawGcd ?? current.consentMode.decoded?.rawGcs ?? currVerdict}`,
      impact: 'Google Ads conversions and GA4 attribution may stop recording after CMP/GTM change.',
    });
  }

  // New pre-consent ad pixel leak
  if (
    previous.consentMode.preConsentAdBeacons.length === 0 &&
    current.consentMode.preConsentAdBeacons.length > 0 &&
    current.cmpDetected.length > 0
  ) {
    changes.push({
      id: 'drift-pre-consent-leak',
      severity: 'critical',
      category: 'consent',
      title: 'New pre-consent ad pixel leak detected',
      previousValue: '0 pre-consent ad beacons',
      currentValue: current.consentMode.preConsentAdBeacons.slice(0, 3).join('; '),
      impact: 'Paid tracking beacons are firing before user consent, creating GDPR/DMA exposure.',
    });
  }

  // 6. New JS runtime errors
  if (current.runtime.pageErrors.length > previous.runtime.pageErrors.length) {
    changes.push({
      id: 'drift-js-errors',
      severity: 'warning',
      category: 'runtime',
      title: 'New uncaught JavaScript runtime error(s) appeared',
      previousValue: `${previous.runtime.pageErrors.length} error(s)`,
      currentValue: `${current.runtime.pageErrors.length} error(s): ${current.runtime.pageErrors[0] ?? ''}`,
      impact: 'Client-side exceptions can silently break checkout flows or tag triggers.',
    });
  }

  // 7. Social OG image or Title regression
  if (previous.seo.title && !current.seo.title) {
    changes.push({
      id: 'drift-title-missing',
      severity: 'warning',
      category: 'seo',
      title: 'Page <title> tag disappeared',
      previousValue: previous.seo.title,
      currentValue: '(empty)',
      impact: 'Search CTR and social shares will degrade.',
    });
  }
  if (
    previous.seo.ogImageStatus === 200 &&
    current.seo.ogImageStatus !== null &&
    current.seo.ogImageStatus !== 200
  ) {
    changes.push({
      id: 'drift-og-image-broken',
      severity: 'warning',
      category: 'seo',
      title: 'OpenGraph preview image broke',
      previousValue: `HTTP 200 (${previous.seo.ogImage})`,
      currentValue: `HTTP ${current.seo.ogImageStatus} (${current.seo.ogImage ?? 'missing'})`,
      impact: 'Social shares on X, LinkedIn, and Slack will lose preview thumbnails.',
    });
  }

  // 8. Overall score drop
  if (previous.score - current.score >= 10) {
    changes.push({
      id: 'drift-score-drop',
      severity: previous.score - current.score >= 25 ? 'critical' : 'warning',
      category: 'availability',
      title: `Revenue Health Score dropped by ${previous.score - current.score} points`,
      previousValue: `${previous.score}/100 (Grade ${previous.grade})`,
      currentValue: `${current.score}/100 (Grade ${current.grade})`,
      impact: 'Multiple health signals regressed since the baseline snapshot.',
    });
  }

  return changes;
}

export function getHighestSeverity(changes: DriftChange[]): 'critical' | 'warning' | 'info' {
  if (changes.some((c) => c.severity === 'critical')) return 'critical';
  if (changes.some((c) => c.severity === 'warning')) return 'warning';
  return 'info';
}

/**
 * Creates a realistic simulated drift snapshot derived from a baseline report
 * so users can test Slack/Discord/Webhook alerts and diff timelines immediately.
 */
export function createSimulatedDriftReport(baseline: AuditReport): AuditReport {
  const cloned = structuredClone(baseline);
  cloned.id = crypto.randomBytes(6).toString('hex');
  cloned.scannedAt = new Date().toISOString();

  // Simulate two classic silent production deploy bugs:
  // 1) Staging "noindex" leaked to production
  cloned.robots.isNoindex = true;
  cloned.robots.metaRobots = 'noindex, nofollow';

  // 2) Drop first analytics/ad tag if present, or inject a broken JS runtime error
  const tagIdx = cloned.tags.findIndex((t) => t.category === 'analytics' || t.category === 'tag-manager' || t.category === 'ads');
  if (tagIdx !== -1) {
    cloned.tags.splice(tagIdx, 1);
  }
  cloned.runtime.pageErrors.push('TypeError: Cannot read properties of undefined (reading "gtag") [Simulated Drift]');

  cloned.score = Math.max(15, baseline.score - 35);
  cloned.grade = cloned.score >= 90 ? 'A' : cloned.score >= 78 ? 'B' : cloned.score >= 62 ? 'C' : cloned.score >= 45 ? 'D' : 'F';
  cloned.issues.unshift({
    id: 'simulated-noindex-leak',
    severity: 'critical',
    category: 'seo',
    title: 'CRITICAL [Simulated]: Page has active "noindex" directive',
    description: 'Simulated staging deploy leak to verify TagDrift alert routing.',
    fix: 'Remove noindex from <meta name="robots">.',
    evidence: 'meta="noindex, nofollow"',
  });
  cloned.summary.critical += 1;

  return cloned;
}
