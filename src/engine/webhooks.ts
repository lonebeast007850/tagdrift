import type { DriftChange, MonitorRecord } from '../types.js';
import { safeFetch, validatePublicUrl } from './urlGuard.js';

export async function dispatchDriftWebhook(params: {
  monitor: MonitorRecord;
  severity: 'critical' | 'warning' | 'info';
  changes: DriftChange[];
  reportUrl: string;
}): Promise<{ delivered: boolean; detail: string }> {
  const { monitor, severity, changes, reportUrl } = params;
  if (!monitor.webhookUrl) {
    return { delivered: false, detail: 'No webhook URL configured' };
  }

  try {
    await validatePublicUrl(monitor.webhookUrl);
  } catch (err) {
    return {
      delivered: false,
      detail: `Blocked webhook URL: ${err instanceof Error ? err.message : 'invalid URL'}`,
    };
  }

  const emoji = severity === 'critical' ? '🚨' : severity === 'warning' ? '⚠️' : 'ℹ️';
  const summaryLines = changes.map((c) => `• [${c.severity.toUpperCase()}] ${c.title}: ${c.previousValue} → ${c.currentValue}`);

  let payload: unknown;

  if (monitor.webhookType === 'slack' || monitor.webhookUrl.includes('hooks.slack.com')) {
    payload = {
      text: `${emoji} TagDrift ${severity.toUpperCase()} Drift Detected on ${monitor.name} (${monitor.url})`,
      blocks: [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: `${emoji} TagDrift Alert: ${monitor.name}`,
          },
        },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*URL:* ${monitor.url}\n*Severity:* \`${severity.toUpperCase()}\`\n*Changes Detected:*\n${summaryLines.join('\n')}\n\n<${reportUrl}|View Full Drift Audit Report →>`,
          },
        },
      ],
    };
  } else if (monitor.webhookType === 'discord' || monitor.webhookUrl.includes('discord.com/api/webhooks')) {
    payload = {
      username: 'TagDrift Monitor',
      embeds: [
        {
          title: `${emoji} ${severity.toUpperCase()} Drift: ${monitor.name}`,
          url: reportUrl,
          color: severity === 'critical' ? 15548997 : severity === 'warning' ? 16776960 : 3447003,
          description: summaryLines.join('\n').slice(0, 3800),
          fields: [
            { name: 'Monitored URL', value: monitor.url, inline: false },
            { name: 'Full Audit Report', value: reportUrl, inline: false },
          ],
          timestamp: new Date().toISOString(),
        },
      ],
    };
  } else {
    payload = {
      event: 'tagdrift.drift_detected',
      timestamp: new Date().toISOString(),
      severity,
      monitor: {
        id: monitor.id,
        name: monitor.name,
        url: monitor.url,
      },
      reportUrl,
      changes,
    };
  }

  try {
    const { response: res } = await safeFetch(monitor.webhookUrl, {
      method: 'POST',
      timeoutMs: 8000,
      maxRedirects: 0, // Webhooks must never follow redirects to internal hosts
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'TagDrift-Webhook/1.0',
      },
      body: JSON.stringify(payload),
    });
    await res.body?.cancel().catch(() => undefined);
    if (!res.ok) {
      return { delivered: false, detail: `HTTP ${res.status} from webhook endpoint` };
    }
    return { delivered: true, detail: `HTTP ${res.status} OK` };
  } catch (err) {
    return {
      delivered: false,
      detail: err instanceof Error ? err.message : 'Webhook request failed',
    };
  }
}
