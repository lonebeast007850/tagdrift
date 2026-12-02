export type Severity = 'critical' | 'warning' | 'info' | 'pass';

export type ScanMode = 'browser' | 'fast';

export interface AuditIssue {
  id: string;
  severity: Severity;
  category: 'tracking' | 'consent' | 'seo' | 'runtime' | 'security' | 'performance';
  title: string;
  description: string;
  fix: string;
  evidence?: string;
}

export interface DetectedTag {
  vendor: string;
  category: 'analytics' | 'ads' | 'tag-manager' | 'cmp' | 'commerce' | 'session';
  ids: string[];
  detectedVia: ('html' | 'network' | 'window')[];
  events: string[];
  firedBeforeConsent?: boolean;
}

export interface ConsentSignalState {
  code: string;
  defaultState: 'not_set' | 'denied' | 'granted' | 'unknown';
  updateState: 'none' | 'denied' | 'granted' | 'unknown';
  effectiveState: 'denied' | 'granted' | 'not_set' | 'unknown';
  summary: string;
}

export interface DecodedConsentMode {
  rawGcs?: string;
  rawGcd?: string;
  version?: string;
  isValid: boolean;
  ad_storage: ConsentSignalState;
  analytics_storage: ConsentSignalState;
  ad_user_data: ConsentSignalState;
  ad_personalization: ConsentSignalState;
  regionHint?: string;
  verdict: 'healthy_granted' | 'healthy_denied_pre_consent' | 'stuck_denied' | 'unconfigured' | 'partial_or_leaking' | 'invalid';
  headline: string;
  explanation: string;
  warnings: string[];
}

export interface RobotsCheckResult {
  robotsUrl: string;
  reachable: boolean;
  statusCode: number | null;
  blocksAllCrawlers: boolean;
  blocksGooglebot: boolean;
  disallowedRootPaths: string[];
  sitemaps: string[];
  metaRobots: string | null;
  xRobotsTag: string | null;
  isNoindex: boolean;
  isNofollow: boolean;
  rawSnippet: string;
}

export interface SeoSnapshot {
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  canonical: string | null;
  h1Count: number;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  ogImageStatus: number | null;
  twitterCard: string | null;
  structuredDataTypes: string[];
}

export interface RuntimeDiagnostics {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: Array<{
    url: string;
    status: number | null;
    resourceType: string;
    reason?: string;
  }>;
  totalRequests: number;
}

export interface AuditReport {
  id: string;
  url: string;
  finalUrl: string;
  hostname: string;
  scannedAt: string;
  scanMode: ScanMode;
  scanRegion?: string;
  durationMs: number;
  httpStatus: number | null;
  ttfbMs: number | null;
  httpsEnabled: boolean;
  securityHeaders: {
    hsts: boolean;
    csp: boolean;
    xFrameOptions: boolean;
    xContentTypeOptions: boolean;
  };
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  summary: {
    critical: number;
    warning: number;
    pass: number;
    info: number;
  };
  tags: DetectedTag[];
  cmpDetected: string[];
  consentMode: {
    gcsValues: string[];
    gcdValues: string[];
    decoded: DecodedConsentMode | null;
    preConsentAdBeacons: string[];
    postAcceptGcs?: string | null;
    postAcceptGcd?: string | null;
    acceptButtonClicked?: boolean;
    cmpBannerVisible?: boolean;
  };
  robots: RobotsCheckResult;
  seo: SeoSnapshot;
  runtime: RuntimeDiagnostics;
  issues: AuditIssue[];
}

export interface MonitorRecord {
  id: string;
  workspaceId: string;
  name: string;
  url: string;
  intervalMinutes: number;
  webhookUrl: string | null;
  webhookType: 'slack' | 'discord' | 'generic';
  emailTarget: string | null;
  scanMode: ScanMode;
  active: boolean;
  lastAuditId: string | null;
  baselineAuditId: string | null;
  lastScore: number | null;
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  consecutiveFailures: number;
  lastAlertHash: string | null;
  lastAlertAt: string | null;
  unsubscribeToken: string;
  createdAt: string;
}

export interface DriftChange {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: 'tracking' | 'consent' | 'seo' | 'runtime' | 'availability';
  title: string;
  previousValue: string;
  currentValue: string;
  impact: string;
}

export interface DriftEventRecord {
  id: string;
  monitorId: string;
  monitorName?: string;
  monitorUrl?: string;
  previousAuditId: string;
  currentAuditId: string;
  severity: 'critical' | 'warning' | 'info';
  changes: DriftChange[];
  webhookDelivered: boolean;
  webhookResponse: string | null;
  createdAt: string;
}

export interface WorkspacePlan {
  id: string;
  plan: 'free' | 'solo' | 'agency';
  maxMonitors: number;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  apiKey: string;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  createdAt: string;
  lastLoginAt: string;
}

export interface AdminStats {
  totalAudits: number;
  auditsLast24h: number;
  auditsLast7d: number;
  totalUsers: number;
  totalMonitors: number;
  activeMonitors: number;
  failingMonitors: number;
  totalDriftEvents: number;
  waitlistCount: number;
  dbSizeKb: number;
  eventCounts7d: Array<{ event: string; count: number }>;
  topHosts7d: Array<{ hostname: string; count: number }>;
}
