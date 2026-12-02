import crypto from 'node:crypto';
import {
  getAudit,
  getMonitor,
  listDueMonitors,
  pruneOldData,
  recordMonitorAlertState,
  recordMonitorFailure,
  saveAudit,
  saveDriftEvent,
  trackEvent,
  updateMonitorAfterRun,
} from '../db/database.js';
import type { AuditReport, DriftChange, DriftEventRecord, MonitorRecord } from '../types.js';
import { createOutageAuditReport, runSiteAudit } from './auditEngine.js';
import { createSimulatedDriftReport, detectDrift, getHighestSeverity } from './driftDetector.js';
import { dispatchDriftEmail } from './emailAlerts.js';
import { dispatchDriftWebhook } from './webhooks.js';

let schedulerTimer: NodeJS.Timeout | null = null;
let lastPruneDate = '';
let isPolling = false;

function computeDriftHash(changes: DriftChange[]): string {
  const sig = changes
    .map((c) => `${c.id}:${c.currentValue}`)
    .sort()
    .join('|');
  return crypto.createHash('sha256').update(sig).digest('hex').slice(0, 24);
}

function isDuplicateAlertWithin24h(monitor: MonitorRecord, hash: string): boolean {
  if (!monitor.lastAlertHash || !monitor.lastAlertAt) return false;
  if (monitor.lastAlertHash !== hash) return false;
  const ageMs = Date.now() - new Date(monitor.lastAlertAt).getTime();
  return ageMs < 24 * 3600_000;
}

async function deliverAllAlerts(params: {
  monitor: MonitorRecord;
  severity: 'critical' | 'warning' | 'info';
  changes: DriftChange[];
  reportUrl: string;
  appBaseUrl: string;
}): Promise<{ delivered: boolean; detail: string }> {
  const results: string[] = [];
  let anyDelivered = false;

  if (params.monitor.emailTarget) {
    const emailRes = await dispatchDriftEmail(params);
    if (emailRes.delivered) anyDelivered = true;
    results.push(emailRes.detail);
  }
  if (params.monitor.webhookUrl) {
    const hookRes = await dispatchDriftWebhook(params);
    if (hookRes.delivered) anyDelivered = true;
    results.push(`Webhook: ${hookRes.detail}`);
  }
  if (!results.length) {
    return { delivered: false, detail: 'No email or webhook configured' };
  }
  return { delivered: anyDelivered, detail: results.join(' · ') };
}

export async function runMonitorCheckNow(
  monitorId: string,
  appBaseUrl: string,
  workspaceId?: string
): Promise<{ audit: AuditReport; driftEvent: DriftEventRecord | null }> {
  const monitor = getMonitor(monitorId, workspaceId);
  if (!monitor) {
    throw new Error(`Monitor ${monitorId} not found`);
  }

  const previousAudit = monitor.baselineAuditId
    ? getAudit(monitor.baselineAuditId)
    : monitor.lastAuditId
      ? getAudit(monitor.lastAuditId)
      : null;

  let audit: AuditReport;
  let failedOutage = false;

  try {
    audit = await runSiteAudit(monitor.url, monitor.scanMode);
    saveAudit(audit, monitor.workspaceId);
    updateMonitorAfterRun(monitor.id, audit, monitor.intervalMinutes, true);
  } catch (err) {
    // Prevent dead-URL 60s infinite retry loops AND notify user of real outage!
    failedOutage = true;
    const msg = err instanceof Error ? err.message : 'Site unreachable';
    audit = createOutageAuditReport(monitor.url, msg, monitor.scanMode);
    saveAudit(audit, monitor.workspaceId);
    recordMonitorFailure(monitor.id, audit, monitor.intervalMinutes);
  }

  let driftEvent: DriftEventRecord | null = null;
  if (previousAudit) {
    const changes = detectDrift(previousAudit, audit);
    if (changes.length > 0) {
      const severity = getHighestSeverity(changes);
      const alertHash = computeDriftHash(changes);
      const suppressed = isDuplicateAlertWithin24h(monitor, alertHash);
      const reportUrl = `${appBaseUrl.replace(/\/$/, '')}/report/${audit.id}?baseline=${encodeURIComponent(previousAudit.id)}`;

      let delivery: { delivered: boolean; detail: string };
      if (suppressed) {
        delivery = {
          delivered: false,
          detail: 'Duplicate alert suppressed (already alerted within 24h — accept new baseline or fix issue)',
        };
      } else {
        delivery = await deliverAllAlerts({
          monitor,
          severity,
          changes,
          reportUrl,
          appBaseUrl,
        });
        recordMonitorAlertState(monitor.id, alertHash);
        trackEvent(failedOutage ? 'drift_outage_caught' : 'drift_real_caught', monitor.url);
      }

      driftEvent = saveDriftEvent({
        monitorId: monitor.id,
        previousAuditId: previousAudit.id,
        currentAuditId: audit.id,
        severity,
        changes,
        webhookDelivered: delivery.delivered,
        webhookResponse: delivery.detail,
      });
    }
  }

  return { audit, driftEvent };
}

export async function runSimulatedDriftTest(
  monitorId: string,
  appBaseUrl: string,
  workspaceId?: string
): Promise<{ audit: AuditReport; driftEvent: DriftEventRecord }> {
  const monitor = getMonitor(monitorId, workspaceId);
  if (!monitor) {
    throw new Error(`Monitor ${monitorId} not found`);
  }
  const baseline = monitor.baselineAuditId
    ? getAudit(monitor.baselineAuditId)
    : monitor.lastAuditId
      ? getAudit(monitor.lastAuditId)
      : null;

  if (!baseline) {
    throw new Error('Run an initial baseline check first before simulating drift.');
  }

  const simulated = createSimulatedDriftReport(baseline);
  saveAudit(simulated, monitor.workspaceId);
  const changes = detectDrift(baseline, simulated);
  const severity = getHighestSeverity(changes);
  const reportUrl = `${appBaseUrl.replace(/\/$/, '')}/report/${simulated.id}?baseline=${encodeURIComponent(baseline.id)}`;
  const delivery = await deliverAllAlerts({
    monitor,
    severity,
    changes,
    reportUrl,
    appBaseUrl,
  });

  const driftEvent = saveDriftEvent({
    monitorId: monitor.id,
    previousAuditId: baseline.id,
    currentAuditId: simulated.id,
    severity,
    changes,
    webhookDelivered: delivery.delivered,
    webhookResponse: delivery.detail,
  });

  return { audit: simulated, driftEvent };
}

export function startMonitorScheduler(appBaseUrl: string): void {
  if (process.env.ENABLE_SCHEDULER === 'false') return;
  if (schedulerTimer) return;

  const pollMs = Math.max(15, Number(process.env.SCHEDULER_POLL_SECONDS ?? 60)) * 1000;
  schedulerTimer = setInterval(async () => {
    if (isPolling) return;
    isPolling = true;
    try {
      const today = new Date().toISOString().slice(0, 10);
      if (today !== lastPruneDate) {
        lastPruneDate = today;
        pruneOldData(30);
      }

      const due = listDueMonitors();
      for (const mon of due) {
        try {
          await runMonitorCheckNow(mon.id, appBaseUrl);
        } catch (err) {
          console.error(`[TagDrift Scheduler] Monitor ${mon.id} (${mon.url}) error:`, err);
        }
      }
    } finally {
      isPolling = false;
    }
  }, pollMs);

  schedulerTimer.unref();
}

export function stopMonitorScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
