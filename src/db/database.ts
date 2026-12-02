import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AdminStats,
  AuditReport,
  AuthUser,
  DriftChange,
  DriftEventRecord,
  MonitorRecord,
  ScanMode,
  WorkspacePlan,
} from '../types.js';

let dbInstance: DatabaseSync | null = null;
let currentDbPath: string | null = null;

export function getDb(customPath?: string): DatabaseSync {
  const dbPath = customPath ?? process.env.DATABASE_PATH ?? path.resolve(process.cwd(), 'data', 'tagdrift.sqlite');
  if (dbInstance && currentDbPath === dbPath) {
    return dbInstance;
  }
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
  }
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS audits (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'default',
      url TEXT NOT NULL,
      hostname TEXT NOT NULL,
      score INTEGER NOT NULL,
      grade TEXT NOT NULL,
      scan_mode TEXT NOT NULL,
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audits_created_at ON audits(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audits_hostname ON audits(hostname);

    CREATE TABLE IF NOT EXISTS monitors (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL DEFAULT 'default',
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      interval_minutes INTEGER NOT NULL DEFAULT 1440,
      webhook_url TEXT,
      webhook_type TEXT NOT NULL DEFAULT 'generic',
      email_target TEXT,
      scan_mode TEXT NOT NULL DEFAULT 'browser',
      active INTEGER NOT NULL DEFAULT 1,
      last_audit_id TEXT,
      baseline_audit_id TEXT,
      last_score INTEGER,
      last_checked_at TEXT,
      next_check_at TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      last_alert_hash TEXT,
      last_alert_at TEXT,
      unsubscribe_token TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS drift_events (
      id TEXT PRIMARY KEY,
      monitor_id TEXT NOT NULL,
      previous_audit_id TEXT NOT NULL,
      current_audit_id TEXT NOT NULL,
      severity TEXT NOT NULL,
      changes_json TEXT NOT NULL,
      webhook_delivered INTEGER NOT NULL DEFAULT 0,
      webhook_response TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (monitor_id) REFERENCES monitors(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_drift_created_at ON drift_events(created_at DESC);

    CREATE TABLE IF NOT EXISTS workspace_plan (
      id TEXT PRIMARY KEY,
      plan TEXT NOT NULL DEFAULT 'free',
      max_monitors INTEGER NOT NULL DEFAULT 5,
      stripe_customer_id TEXT,
      stripe_subscription_id TEXT,
      api_key TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS waitlist_emails (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL DEFAULT 'landing',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS login_tokens (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_login_tokens_email ON login_tokens(email, created_at DESC);

    CREATE TABLE IF NOT EXISTS sessions (
      session_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event TEXT NOT NULL,
      meta TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_analytics_created ON analytics_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_analytics_event ON analytics_events(event, created_at DESC);
  `);

  // Safe migrations for pre-existing local SQLite databases
  const addColIfMissing = (table: string, col: string, def: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  };
  addColIfMissing('monitors', 'workspace_id', "TEXT NOT NULL DEFAULT 'default'");
  addColIfMissing('monitors', 'consecutive_failures', 'INTEGER NOT NULL DEFAULT 0');
  addColIfMissing('monitors', 'last_alert_hash', 'TEXT');
  addColIfMissing('monitors', 'last_alert_at', 'TEXT');
  addColIfMissing('monitors', 'unsubscribe_token', 'TEXT');
  addColIfMissing('audits', 'workspace_id', "TEXT NOT NULL DEFAULT 'default'");
  addColIfMissing('login_tokens', 'failed_attempts', 'INTEGER NOT NULL DEFAULT 0');

  // Backfill missing unsubscribe tokens on legacy monitor rows
  const missingTokens = db
    .prepare("SELECT id FROM monitors WHERE unsubscribe_token IS NULL OR unsubscribe_token = ''")
    .all() as Array<{ id: string }>;
  for (const row of missingTokens) {
    db.prepare('UPDATE monitors SET unsubscribe_token = ? WHERE id = ?').run(
      crypto.randomBytes(16).toString('hex'),
      row.id
    );
  }

  db.exec('CREATE INDEX IF NOT EXISTS idx_monitors_workspace ON monitors(workspace_id, created_at DESC);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_audits_workspace ON audits(workspace_id, created_at DESC);');

  ensureWorkspacePlanRow(db, 'default');

  dbInstance = db;
  currentDbPath = dbPath;
  return db;
}

function ensureWorkspacePlanRow(db: DatabaseSync, workspaceId: string): void {
  const existing = db.prepare('SELECT id FROM workspace_plan WHERE id = ?').get(workspaceId);
  if (!existing) {
    const key =
      workspaceId === 'default' && process.env.TAGDRIFT_API_KEY
        ? process.env.TAGDRIFT_API_KEY
        : `td_${crypto.randomBytes(16).toString('hex')}`;
    const isGuest = workspaceId.startsWith('ws_');
    const maxMonitors = isGuest ? 2 : 5;
    db.prepare(
      `INSERT INTO workspace_plan (id, plan, max_monitors, stripe_customer_id, stripe_subscription_id, api_key, updated_at)
       VALUES (?, ?, ?, NULL, NULL, ?, ?)`
    ).run(workspaceId, 'free', maxMonitors, key, new Date().toISOString());
  }
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentDbPath = null;
  }
}

export function saveAudit(report: AuditReport, workspaceId = 'default'): AuditReport {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO audits (id, workspace_id, url, hostname, score, grade, scan_mode, report_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    report.id,
    workspaceId,
    report.url,
    report.hostname,
    report.score,
    report.grade,
    report.scanMode,
    JSON.stringify(report),
    report.scannedAt
  );
  return report;
}

export function getAudit(id: string): AuditReport | null {
  const db = getDb();
  const row = db.prepare('SELECT report_json FROM audits WHERE id = ?').get(id) as { report_json: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.report_json) as AuditReport;
}

export function getLatestAuditIdForHost(hostname: string): string | null {
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM audits WHERE LOWER(hostname) = LOWER(?) ORDER BY created_at DESC LIMIT 1')
    .get(hostname) as { id: string } | undefined;
  return row ? row.id : null;
}

export function listRecentAudits(
  limit = 15,
  workspaceId?: string
): Array<{
  id: string;
  url: string;
  hostname: string;
  score: number;
  grade: string;
  scanMode: string;
  scannedAt: string;
}> {
  const db = getDb();
  const rows = workspaceId
    ? (db
        .prepare(
          'SELECT id, url, hostname, score, grade, scan_mode, created_at FROM audits WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?'
        )
        .all(workspaceId, limit) as Array<{
        id: string;
        url: string;
        hostname: string;
        score: number;
        grade: string;
        scan_mode: string;
        created_at: string;
      }>)
    : (db
        .prepare(
          'SELECT id, url, hostname, score, grade, scan_mode, created_at FROM audits ORDER BY created_at DESC LIMIT ?'
        )
        .all(limit) as Array<{
        id: string;
        url: string;
        hostname: string;
        score: number;
        grade: string;
        scan_mode: string;
        created_at: string;
      }>);
  return rows.map((r) => ({
    id: r.id,
    url: r.url,
    hostname: r.hostname,
    score: r.score,
    grade: r.grade,
    scanMode: r.scan_mode,
    scannedAt: r.created_at,
  }));
}

function mapMonitorRow(row: Record<string, unknown>): MonitorRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id || 'default'),
    name: String(row.name),
    url: String(row.url),
    intervalMinutes: Number(row.interval_minutes),
    webhookUrl: row.webhook_url ? String(row.webhook_url) : null,
    webhookType: (row.webhook_type as MonitorRecord['webhookType']) || 'generic',
    emailTarget: row.email_target ? String(row.email_target) : null,
    scanMode: (row.scan_mode as ScanMode) || 'browser',
    active: Number(row.active) === 1,
    lastAuditId: row.last_audit_id ? String(row.last_audit_id) : null,
    baselineAuditId: row.baseline_audit_id ? String(row.baseline_audit_id) : null,
    lastScore: row.last_score !== null && row.last_score !== undefined ? Number(row.last_score) : null,
    lastCheckedAt: row.last_checked_at ? String(row.last_checked_at) : null,
    nextCheckAt: row.next_check_at ? String(row.next_check_at) : null,
    consecutiveFailures: Number(row.consecutive_failures ?? 0),
    lastAlertHash: row.last_alert_hash ? String(row.last_alert_hash) : null,
    lastAlertAt: row.last_alert_at ? String(row.last_alert_at) : null,
    unsubscribeToken: String(row.unsubscribe_token ?? ''),
    createdAt: String(row.created_at),
  };
}

export function createMonitor(input: {
  workspaceId?: string;
  name: string;
  url: string;
  intervalMinutes: number;
  webhookUrl?: string | null;
  webhookType?: MonitorRecord['webhookType'];
  emailTarget?: string | null;
  scanMode?: ScanMode;
  baselineAuditId?: string | null;
  lastScore?: number | null;
}): MonitorRecord {
  const db = getDb();
  const workspaceId = input.workspaceId ?? 'default';
  ensureWorkspacePlanRow(db, workspaceId);
  const id = `mon_${crypto.randomBytes(5).toString('hex')}`;
  const unsubscribeToken = crypto.randomBytes(16).toString('hex');
  const now = new Date();
  const nextCheck = new Date(now.getTime() + input.intervalMinutes * 60_000).toISOString();

  db.prepare(
    `INSERT INTO monitors (
      id, workspace_id, name, url, interval_minutes, webhook_url, webhook_type, email_target,
      scan_mode, active, last_audit_id, baseline_audit_id, last_score,
      last_checked_at, next_check_at, consecutive_failures, unsubscribe_token, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    id,
    workspaceId,
    input.name,
    input.url,
    input.intervalMinutes,
    input.webhookUrl ?? null,
    input.webhookType ?? 'generic',
    input.emailTarget ?? null,
    input.scanMode ?? 'browser',
    input.baselineAuditId ?? null,
    input.baselineAuditId ?? null,
    input.lastScore ?? null,
    input.baselineAuditId ? now.toISOString() : null,
    nextCheck,
    unsubscribeToken,
    now.toISOString()
  );

  return getMonitor(id, workspaceId)!;
}

export function getMonitor(id: string, workspaceId?: string): MonitorRecord | null {
  const db = getDb();
  const row = workspaceId
    ? (db.prepare('SELECT * FROM monitors WHERE id = ? AND workspace_id = ?').get(id, workspaceId) as
        | Record<string, unknown>
        | undefined)
    : (db.prepare('SELECT * FROM monitors WHERE id = ?').get(id) as Record<string, unknown> | undefined);
  return row ? mapMonitorRow(row) : null;
}

export function listMonitors(workspaceId?: string): MonitorRecord[] {
  const db = getDb();
  const rows = workspaceId
    ? (db
        .prepare('SELECT * FROM monitors WHERE workspace_id = ? ORDER BY created_at DESC')
        .all(workspaceId) as Array<Record<string, unknown>>)
    : (db.prepare('SELECT * FROM monitors ORDER BY created_at DESC').all() as Array<Record<string, unknown>>);
  return rows.map(mapMonitorRow);
}

export function listDueMonitors(nowIso: string = new Date().toISOString()): MonitorRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM monitors WHERE active = 1 AND (next_check_at IS NULL OR next_check_at <= ?)')
    .all(nowIso) as Array<Record<string, unknown>>;
  return rows.map(mapMonitorRow);
}

export function updateMonitorAfterRun(
  id: string,
  audit: AuditReport,
  intervalMinutes: number,
  setBaselineIfEmpty = true
): MonitorRecord | null {
  const db = getDb();
  const existing = getMonitor(id);
  if (!existing) return null;
  const baselineId = setBaselineIfEmpty && !existing.baselineAuditId ? audit.id : existing.baselineAuditId;
  const nextCheck = new Date(Date.now() + intervalMinutes * 60_000).toISOString();

  db.prepare(
    `UPDATE monitors
     SET last_audit_id = ?, baseline_audit_id = ?, last_score = ?, last_checked_at = ?,
         next_check_at = ?, consecutive_failures = 0
     WHERE id = ?`
  ).run(audit.id, baselineId, audit.score, audit.scannedAt, nextCheck, id);

  return getMonitor(id);
}

export function recordMonitorFailure(
  id: string,
  audit: AuditReport,
  baseIntervalMinutes: number
): { monitor: MonitorRecord | null; autoPaused: boolean } {
  const db = getDb();
  const existing = getMonitor(id);
  if (!existing) return { monitor: null, autoPaused: false };

  const failures = existing.consecutiveFailures + 1;
  // Exponential backoff (up to 4x base interval) & auto-pause after 5 consecutive unreachable scans
  const autoPaused = failures >= 5;
  const backoffMultiplier = Math.min(4, Math.pow(2, failures - 1));
  const nextCheck = new Date(Date.now() + baseIntervalMinutes * backoffMultiplier * 60_000).toISOString();

  db.prepare(
    `UPDATE monitors
     SET last_audit_id = ?, last_score = ?, last_checked_at = ?, next_check_at = ?,
         consecutive_failures = ?, active = ?
     WHERE id = ?`
  ).run(audit.id, audit.score, audit.scannedAt, nextCheck, failures, autoPaused ? 0 : 1, id);

  return { monitor: getMonitor(id), autoPaused };
}

export function recordMonitorAlertState(id: string, alertHash: string): void {
  const db = getDb();
  db.prepare('UPDATE monitors SET last_alert_hash = ?, last_alert_at = ? WHERE id = ?').run(
    alertHash,
    new Date().toISOString(),
    id
  );
}

export function setMonitorBaseline(id: string, workspaceId: string, auditId?: string): MonitorRecord | null {
  const db = getDb();
  const existing = getMonitor(id, workspaceId);
  if (!existing) return null;
  const targetAuditId = auditId ?? existing.lastAuditId;
  if (!targetAuditId) return null;
  const audit = getAudit(targetAuditId);
  if (!audit) return null;

  db.prepare(
    `UPDATE monitors
     SET baseline_audit_id = ?, last_score = ?, last_alert_hash = NULL, last_alert_at = NULL
     WHERE id = ? AND workspace_id = ?`
  ).run(targetAuditId, audit.score, id, workspaceId);

  return getMonitor(id, workspaceId);
}

export function pauseMonitorByUnsubscribeToken(token: string): MonitorRecord | null {
  if (!token || !/^[a-f0-9]{32}$/.test(token)) return null;
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM monitors WHERE unsubscribe_token = ?')
    .get(token) as Record<string, unknown> | undefined;
  if (!row) return null;
  const id = String(row.id);
  db.prepare('UPDATE monitors SET active = 0, email_target = NULL WHERE id = ?').run(id);
  return getMonitor(id);
}

export function updateMonitorSettings(
  id: string,
  workspaceId: string,
  updates: {
    name?: string;
    webhookUrl?: string | null;
    webhookType?: MonitorRecord['webhookType'];
    emailTarget?: string | null;
    intervalMinutes?: number;
    active?: boolean;
  }
): MonitorRecord | null {
  const db = getDb();
  const existing = getMonitor(id, workspaceId);
  if (!existing) return null;

  const nextName = updates.name !== undefined ? updates.name : existing.name;
  const nextWebhookUrl = updates.webhookUrl !== undefined ? updates.webhookUrl : existing.webhookUrl;
  const nextWebhookType = updates.webhookType !== undefined ? updates.webhookType : existing.webhookType;
  const nextEmailTarget = updates.emailTarget !== undefined ? updates.emailTarget : existing.emailTarget;
  const nextInterval = updates.intervalMinutes !== undefined ? updates.intervalMinutes : existing.intervalMinutes;
  const nextActive = updates.active !== undefined ? updates.active : existing.active;
  const nextCheckAt =
    updates.intervalMinutes !== undefined
      ? new Date(Date.now() + nextInterval * 60_000).toISOString()
      : existing.nextCheckAt;

  db.prepare(
    `UPDATE monitors
     SET name = ?, webhook_url = ?, webhook_type = ?, email_target = ?, interval_minutes = ?,
         active = ?, next_check_at = ?, consecutive_failures = CASE WHEN ? = 1 THEN 0 ELSE consecutive_failures END
     WHERE id = ? AND workspace_id = ?`
  ).run(
    nextName,
    nextWebhookUrl,
    nextWebhookType,
    nextEmailTarget,
    nextInterval,
    nextActive ? 1 : 0,
    nextCheckAt,
    nextActive ? 1 : 0,
    id,
    workspaceId
  );

  return getMonitor(id, workspaceId);
}

export function deleteMonitor(id: string, workspaceId?: string): boolean {
  const db = getDb();
  const res = workspaceId
    ? db.prepare('DELETE FROM monitors WHERE id = ? AND workspace_id = ?').run(id, workspaceId)
    : db.prepare('DELETE FROM monitors WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export function saveDriftEvent(input: {
  monitorId: string;
  previousAuditId: string;
  currentAuditId: string;
  severity: DriftEventRecord['severity'];
  changes: DriftChange[];
  webhookDelivered: boolean;
  webhookResponse: string | null;
}): DriftEventRecord {
  const db = getDb();
  const id = `drf_${crypto.randomBytes(5).toString('hex')}`;
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO drift_events (
      id, monitor_id, previous_audit_id, current_audit_id, severity, changes_json,
      webhook_delivered, webhook_response, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.monitorId,
    input.previousAuditId,
    input.currentAuditId,
    input.severity,
    JSON.stringify(input.changes),
    input.webhookDelivered ? 1 : 0,
    input.webhookResponse,
    createdAt
  );

  return {
    id,
    monitorId: input.monitorId,
    previousAuditId: input.previousAuditId,
    currentAuditId: input.currentAuditId,
    severity: input.severity,
    changes: input.changes,
    webhookDelivered: input.webhookDelivered,
    webhookResponse: input.webhookResponse,
    createdAt,
  };
}

export function listDriftEvents(limit = 25, workspaceId?: string): DriftEventRecord[] {
  const db = getDb();
  const rows = workspaceId
    ? (db
        .prepare(
          `SELECT d.*, m.name AS monitor_name, m.url AS monitor_url
           FROM drift_events d
           INNER JOIN monitors m ON m.id = d.monitor_id
           WHERE m.workspace_id = ?
           ORDER BY d.created_at DESC
           LIMIT ?`
        )
        .all(workspaceId, limit) as Array<Record<string, unknown>>)
    : (db
        .prepare(
          `SELECT d.*, m.name AS monitor_name, m.url AS monitor_url
           FROM drift_events d
           LEFT JOIN monitors m ON m.id = d.monitor_id
           ORDER BY d.created_at DESC
           LIMIT ?`
        )
        .all(limit) as Array<Record<string, unknown>>);

  return rows.map((row) => ({
    id: String(row.id),
    monitorId: String(row.monitor_id),
    monitorName: row.monitor_name ? String(row.monitor_name) : undefined,
    monitorUrl: row.monitor_url ? String(row.monitor_url) : undefined,
    previousAuditId: String(row.previous_audit_id),
    currentAuditId: String(row.current_audit_id),
    severity: row.severity as DriftEventRecord['severity'],
    changes: JSON.parse(String(row.changes_json)) as DriftChange[],
    webhookDelivered: Number(row.webhook_delivered) === 1,
    webhookResponse: row.webhook_response ? String(row.webhook_response) : null,
    createdAt: String(row.created_at),
  }));
}

export function getWorkspacePlan(workspaceId = 'default'): WorkspacePlan {
  const db = getDb();
  ensureWorkspacePlanRow(db, workspaceId);
  const row = db.prepare('SELECT * FROM workspace_plan WHERE id = ?').get(workspaceId) as Record<string, unknown>;
  return {
    id: String(row.id),
    plan: row.plan as WorkspacePlan['plan'],
    maxMonitors: Number(row.max_monitors),
    stripeCustomerId: row.stripe_customer_id ? String(row.stripe_customer_id) : null,
    stripeSubscriptionId: row.stripe_subscription_id ? String(row.stripe_subscription_id) : null,
    apiKey: String(row.api_key),
    updatedAt: String(row.updated_at),
  };
}

export function getWorkspaceIdByApiKey(apiKey: string | undefined): string | null {
  if (!apiKey || apiKey.length < 10) return null;
  const db = getDb();
  const row = db.prepare('SELECT id FROM workspace_plan WHERE api_key = ?').get(apiKey.trim()) as
    | { id: string }
    | undefined;
  return row ? row.id : null;
}

export function getWorkspaceIdByStripeSub(subscriptionId: string): string | null {
  if (!subscriptionId) return null;
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM workspace_plan WHERE stripe_subscription_id = ?')
    .get(subscriptionId) as { id: string } | undefined;
  return row ? row.id : null;
}

export function updateWorkspacePlan(updates: {
  workspaceId?: string;
  plan: WorkspacePlan['plan'];
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
}): WorkspacePlan {
  const db = getDb();
  const workspaceId = updates.workspaceId ?? 'default';
  ensureWorkspacePlanRow(db, workspaceId);
  const maxMonitors = updates.plan === 'agency' ? 50 : updates.plan === 'solo' ? 15 : workspaceId.startsWith('ws_') ? 2 : 5;
  db.prepare(
    `UPDATE workspace_plan
     SET plan = ?, max_monitors = ?, stripe_customer_id = COALESCE(?, stripe_customer_id),
         stripe_subscription_id = COALESCE(?, stripe_subscription_id), updated_at = ?
     WHERE id = ?`
  ).run(
    updates.plan,
    maxMonitors,
    updates.stripeCustomerId ?? null,
    updates.stripeSubscriptionId ?? null,
    new Date().toISOString(),
    workspaceId
  );
  return getWorkspacePlan(workspaceId);
}

export function saveWaitlistEmail(email: string, source = 'landing'): { saved: boolean; total: number } {
  const db = getDb();
  const normalized = email.trim().toLowerCase();
  db.prepare(`INSERT OR IGNORE INTO waitlist_emails (email, source, created_at) VALUES (?, ?, ?)`).run(
    normalized,
    source,
    new Date().toISOString()
  );
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM waitlist_emails').get() as { cnt: number };
  return { saved: true, total: Number(row.cnt) };
}

export function countWaitlistEmails(): number {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM waitlist_emails').get() as { cnt: number };
  return Number(row.cnt);
}

// --- Passwordless Email Auth (5-Attempt OTP Lockout, Magic Links & Sessions) ---

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function createLoginChallenge(rawEmail: string): {
  email: string;
  magicToken: string;
  code: string;
  expiresAt: string;
} {
  const db = getDb();
  const email = rawEmail.trim().toLowerCase();
  const magicToken = crypto.randomBytes(24).toString('hex');
  const code = String(crypto.randomInt(100000, 1000000));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60_000).toISOString();

  db.prepare('UPDATE login_tokens SET used = 1 WHERE email = ? AND used = 0').run(email);
  db.prepare(
    `INSERT INTO login_tokens (token_hash, email, code_hash, failed_attempts, expires_at, used, created_at)
     VALUES (?, ?, ?, 0, ?, 0, ?)`
  ).run(sha256(magicToken), email, sha256(`${email}:${code}`), expiresAt, now.toISOString());

  return { email, magicToken, code, expiresAt };
}

export function upsertUserByEmail(rawEmail: string): AuthUser {
  const db = getDb();
  const email = rawEmail.trim().toLowerCase();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as Record<string, unknown> | undefined;

  if (existing) {
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, String(existing.id));
    ensureWorkspacePlanRow(db, String(existing.id));
    return {
      id: String(existing.id),
      email: String(existing.email),
      createdAt: String(existing.created_at),
      lastLoginAt: now,
    };
  }

  const id = `usr_${crypto.randomBytes(10).toString('hex')}`;
  db.prepare('INSERT INTO users (id, email, created_at, last_login_at) VALUES (?, ?, ?, ?)').run(id, email, now, now);
  ensureWorkspacePlanRow(db, id);
  return { id, email, createdAt: now, lastLoginAt: now };
}

export function getUserById(userId: string): AuthUser | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    createdAt: String(row.created_at),
    lastLoginAt: String(row.last_login_at),
  };
}

export function verifyMagicToken(rawToken: string): AuthUser | null {
  const db = getDb();
  const tokenHash = sha256(rawToken.trim());
  const row = db
    .prepare('SELECT * FROM login_tokens WHERE token_hash = ? AND used = 0')
    .get(tokenHash) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() < Date.now()) {
    db.prepare('UPDATE login_tokens SET used = 1 WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  db.prepare('UPDATE login_tokens SET used = 1 WHERE token_hash = ?').run(tokenHash);
  return upsertUserByEmail(String(row.email));
}

export function verifyLoginCode(
  rawEmail: string,
  rawCode: string
): { user: AuthUser | null; lockedOut: boolean; remainingAttempts: number } {
  const db = getDb();
  const email = rawEmail.trim().toLowerCase();
  const code = rawCode.replace(/\s+/g, '');

  const latest = db
    .prepare('SELECT * FROM login_tokens WHERE email = ? AND used = 0 ORDER BY created_at DESC LIMIT 1')
    .get(email) as Record<string, unknown> | undefined;

  if (!latest) {
    return { user: null, lockedOut: false, remainingAttempts: 0 };
  }

  const tokenHash = String(latest.token_hash);
  if (new Date(String(latest.expires_at)).getTime() < Date.now()) {
    db.prepare('UPDATE login_tokens SET used = 1 WHERE token_hash = ?').run(tokenHash);
    return { user: null, lockedOut: false, remainingAttempts: 0 };
  }

  const expectedHash = String(latest.code_hash);
  const candidateHash = sha256(`${email}:${code}`);
  const match =
    expectedHash.length === candidateHash.length &&
    crypto.timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(candidateHash, 'hex'));

  if (!match) {
    const nextFails = Number(latest.failed_attempts ?? 0) + 1;
    const lockedOut = nextFails >= 5;
    db.prepare('UPDATE login_tokens SET failed_attempts = ?, used = CASE WHEN ? >= 5 THEN 1 ELSE used END WHERE token_hash = ?').run(
      nextFails,
      nextFails,
      tokenHash
    );
    return { user: null, lockedOut, remainingAttempts: Math.max(0, 5 - nextFails) };
  }

  db.prepare('UPDATE login_tokens SET used = 1 WHERE token_hash = ?').run(tokenHash);
  return { user: upsertUserByEmail(email), lockedOut: false, remainingAttempts: 5 };
}

export function createUserSession(userId: string): { sessionToken: string; expiresAt: string } {
  const db = getDb();
  const sessionToken = crypto.randomBytes(24).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60_000).toISOString();
  db.prepare('INSERT INTO sessions (session_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
    sha256(sessionToken),
    userId,
    expiresAt,
    now.toISOString()
  );
  return { sessionToken, expiresAt };
}

export function getUserBySessionToken(rawSessionToken: string | undefined): AuthUser | null {
  if (!rawSessionToken || !/^[a-f0-9]{48}$/.test(rawSessionToken)) return null;
  const db = getDb();
  const sessionHash = sha256(rawSessionToken);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at AS session_expires_at
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.session_hash = ?`
    )
    .get(sessionHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (new Date(String(row.session_expires_at)).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE session_hash = ?').run(sessionHash);
    return null;
  }
  return {
    id: String(row.id),
    email: String(row.email),
    createdAt: String(row.created_at),
    lastLoginAt: String(row.last_login_at),
  };
}

export function deleteSession(rawSessionToken: string | undefined): void {
  if (!rawSessionToken) return;
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE session_hash = ?').run(sha256(rawSessionToken));
}

export function mergeGuestWorkspaceIntoUser(guestWorkspaceId: string | undefined, userId: string): void {
  if (!guestWorkspaceId || guestWorkspaceId === userId || !guestWorkspaceId.startsWith('ws_')) return;
  const db = getDb();
  db.prepare('UPDATE monitors SET workspace_id = ? WHERE workspace_id = ?').run(userId, guestWorkspaceId);
  db.prepare('UPDATE audits SET workspace_id = ? WHERE workspace_id = ?').run(userId, guestWorkspaceId);
}

// --- Founder Telemetry, Exports & Maintenance Pruning ---

export function trackEvent(event: string, meta?: string): void {
  try {
    const db = getDb();
    db.prepare('INSERT INTO analytics_events (event, meta, created_at) VALUES (?, ?, ?)').run(
      event.slice(0, 60),
      meta ? meta.slice(0, 200) : null,
      new Date().toISOString()
    );
  } catch {
    // non-fatal telemetry
  }
}

export function getAdminStats(): AdminStats {
  const db = getDb();
  const now = Date.now();
  const iso24h = new Date(now - 24 * 3600_000).toISOString();
  const iso7d = new Date(now - 7 * 24 * 3600_000).toISOString();

  const count = (sql: string, ...args: (string | number)[]) =>
    Number((db.prepare(sql).get(...args) as { cnt: number }).cnt);

  let dbSizeKb = 0;
  if (currentDbPath && currentDbPath !== ':memory:' && fs.existsSync(currentDbPath)) {
    dbSizeKb = Math.round(fs.statSync(currentDbPath).size / 1024);
  }

  const eventCounts7d = db
    .prepare('SELECT event, COUNT(*) AS count FROM analytics_events WHERE created_at >= ? GROUP BY event ORDER BY count DESC LIMIT 15')
    .all(iso7d) as Array<{ event: string; count: number }>;

  const topHosts7d = db
    .prepare('SELECT hostname, COUNT(*) AS count FROM audits WHERE created_at >= ? GROUP BY hostname ORDER BY count DESC LIMIT 10')
    .all(iso7d) as Array<{ hostname: string; count: number }>;

  return {
    totalAudits: count('SELECT COUNT(*) AS cnt FROM audits'),
    auditsLast24h: count('SELECT COUNT(*) AS cnt FROM audits WHERE created_at >= ?', iso24h),
    auditsLast7d: count('SELECT COUNT(*) AS cnt FROM audits WHERE created_at >= ?', iso7d),
    totalUsers: count('SELECT COUNT(*) AS cnt FROM users'),
    totalMonitors: count('SELECT COUNT(*) AS cnt FROM monitors'),
    activeMonitors: count('SELECT COUNT(*) AS cnt FROM monitors WHERE active = 1'),
    failingMonitors: count('SELECT COUNT(*) AS cnt FROM monitors WHERE consecutive_failures > 0'),
    totalDriftEvents: count('SELECT COUNT(*) AS cnt FROM drift_events'),
    waitlistCount: count('SELECT COUNT(*) AS cnt FROM waitlist_emails'),
    dbSizeKb,
    eventCounts7d: eventCounts7d.map((r) => ({ event: String(r.event), count: Number(r.count) })),
    topHosts7d: topHosts7d.map((r) => ({ hostname: String(r.hostname), count: Number(r.count) })),
  };
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export function exportWaitlistCsv(): string {
  const db = getDb();
  const rows = db.prepare('SELECT email, source, created_at FROM waitlist_emails ORDER BY created_at DESC').all() as Array<
    Record<string, unknown>
  >;
  return ['email,source,created_at', ...rows.map((r) => `${csvCell(r.email)},${csvCell(r.source)},${csvCell(r.created_at)}`)].join('\n');
}

export function exportUsersCsv(): string {
  const db = getDb();
  const rows = db.prepare('SELECT id, email, created_at, last_login_at FROM users ORDER BY created_at DESC').all() as Array<
    Record<string, unknown>
  >;
  return [
    'id,email,created_at,last_login_at',
    ...rows.map((r) => `${csvCell(r.id)},${csvCell(r.email)},${csvCell(r.created_at)},${csvCell(r.last_login_at)}`),
  ].join('\n');
}

export function pruneOldData(retentionDays = 30): { prunedAudits: number; prunedTokens: number } {
  const db = getDb();
  const cutoffIso = new Date(Date.now() - retentionDays * 24 * 3600_000).toISOString();
  const nowIso = new Date().toISOString();

  const tokRes = db.prepare('DELETE FROM login_tokens WHERE expires_at < ? OR used = 1').run(nowIso);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso);
  db.prepare('DELETE FROM analytics_events WHERE created_at < ?').run(cutoffIso);

  const auditRes = db
    .prepare(
      `DELETE FROM audits
       WHERE created_at < ?
         AND id NOT IN (SELECT baseline_audit_id FROM monitors WHERE baseline_audit_id IS NOT NULL)
         AND id NOT IN (SELECT last_audit_id FROM monitors WHERE last_audit_id IS NOT NULL)
         AND id NOT IN (SELECT previous_audit_id FROM drift_events)
         AND id NOT IN (SELECT current_audit_id FROM drift_events)`
    )
    .run(cutoffIso);

  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore on :memory:
  }

  return {
    prunedAudits: Number(auditRes.changes),
    prunedTokens: Number(tokRes.changes),
  };
}
