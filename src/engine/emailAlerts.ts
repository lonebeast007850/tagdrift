import type { DriftChange, MonitorRecord } from '../types.js';
import { escapeHtml } from '../web/layout.js';

export function isEmailLive(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.startsWith('re_'));
}

// Daily drift-email send budget protecting Resend free tier (100/day) so auth emails never starve
let dailyDriftDate = new Date().toISOString().slice(0, 10);
let dailyDriftSent = 0;

function checkAndConsumeDailyDriftBudget(): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dailyDriftDate) {
    dailyDriftDate = today;
    dailyDriftSent = 0;
  }
  const limit = Number(process.env.MAX_DAILY_DRIFT_EMAILS ?? 60);
  if (dailyDriftSent >= limit) return false;
  dailyDriftSent++;
  return true;
}

export function buildDriftEmailHtml(params: {
  monitor: MonitorRecord;
  severity: 'critical' | 'warning' | 'info';
  changes: DriftChange[];
  reportUrl: string;
  dashboardUrl: string;
  unsubscribeUrl: string;
}): string {
  const { monitor, severity, changes, reportUrl, dashboardUrl, unsubscribeUrl } = params;
  const badgeColor = severity === 'critical' ? '#ef4444' : severity === 'warning' ? '#f59e0b' : '#3b82f6';
  const rows = changes
    .map(
      (c) => `
      <tr>
        <td style="padding:12px 14px;border-bottom:1px solid #1e293b;">
          <div style="font-weight:600;color:#f8fafc;margin-bottom:4px;">[${escapeHtml(c.severity.toUpperCase())}] ${escapeHtml(c.title)}</div>
          <div style="font-size:13px;color:#94a3b8;font-family:monospace;">
            ${escapeHtml(c.previousValue)} &rarr; <span style="color:#fca5a5;">${escapeHtml(c.currentValue)}</span>
          </div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">${escapeHtml(c.impact)}</div>
        </td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#08090a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f8fafc;">
  <div style="max-width:600px;margin:0 auto;background:#101219;border:1px solid #1e293b;border-radius:14px;overflow:hidden;">
    <div style="padding:20px 24px;border-bottom:1px solid #1e293b;background:#0d1018;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${badgeColor}22;color:${badgeColor};border:1px solid ${badgeColor}66;font-size:11px;font-weight:700;text-transform:uppercase;">
        ${escapeHtml(severity)} DRIFT DETECTED
      </span>
      <h1 style="margin:12px 0 4px;font-size:20px;color:#ffffff;">${escapeHtml(monitor.name)}</h1>
      <div style="font-size:13px;color:#94a3b8;font-family:monospace;word-break:break-all;">${escapeHtml(monitor.url)}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;">
      <tbody>${rows}</tbody>
    </table>
    <div style="padding:20px 24px;">
      <a href="${escapeHtml(reportUrl)}" style="display:inline-block;padding:11px 20px;border-radius:10px;background:#f7f8f8;color:#08090a;text-decoration:none;font-weight:600;font-size:14px;margin-right:10px;">
        View Drift Diff Report &rarr;
      </a>
      <a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;padding:11px 16px;border-radius:10px;background:#1e293b;color:#f8fafc;text-decoration:none;font-weight:500;font-size:13px;">
        Accept New Baseline / Manage
      </a>
      <p style="margin:18px 0 0;font-size:12px;color:#94a3b8;">
        Don't want alerts for this URL? <a href="${escapeHtml(unsubscribeUrl)}" style="color:#a5b4fc;">Pause &amp; unsubscribe in 1 click</a>.
      </p>
      <p style="margin:8px 0 0;font-size:11px;color:#64748b;">
        Sent automatically by TagDrift. Technical diagnostics only — not legal or GDPR compliance advice.
      </p>
    </div>
  </div>
</body>
</html>`;
}

export async function dispatchDriftEmail(params: {
  monitor: MonitorRecord;
  severity: 'critical' | 'warning' | 'info';
  changes: DriftChange[];
  reportUrl: string;
  appBaseUrl: string;
}): Promise<{ delivered: boolean; detail: string }> {
  const { monitor, severity, changes, reportUrl, appBaseUrl } = params;
  if (!monitor.emailTarget) {
    return { delivered: false, detail: 'No alert email configured' };
  }

  const base = appBaseUrl.replace(/\/$/, '');
  const dashboardUrl = `${base}/dashboard`;
  const unsubscribeUrl = `${base}/monitors/unsubscribe?token=${encodeURIComponent(monitor.unsubscribeToken)}`;
  const subject = `[TagDrift ${severity.toUpperCase()}] ${changes.length} change(s) detected on ${monitor.name}`;
  const html = buildDriftEmailHtml({
    monitor,
    severity,
    changes,
    reportUrl,
    dashboardUrl,
    unsubscribeUrl,
  });
  const text = [
    `TagDrift ${severity.toUpperCase()} Alert for ${monitor.name} (${monitor.url})`,
    '',
    ...changes.map((c) => `- [${c.severity.toUpperCase()}] ${c.title}: ${c.previousValue} -> ${c.currentValue}`),
    '',
    `Drift Report: ${reportUrl}`,
    `Manage / Accept Baseline: ${dashboardUrl}`,
    `Pause & Unsubscribe: ${unsubscribeUrl}`,
  ].join('\n');

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !apiKey.startsWith('re_')) {
    console.log(`[TagDrift Email Sandbox] Would send to ${monitor.emailTarget} | Subject: ${subject}`);
    return {
      delivered: false,
      detail: `Email alert queued for ${monitor.emailTarget} (local preview mode)`,
    };
  }

  if (!checkAndConsumeDailyDriftBudget()) {
    return {
      delivered: false,
      detail: 'Daily drift email cap reached (webhook still active)',
    };
  }

  const from = process.env.EMAIL_FROM || 'TagDrift Alerts <onboarding@resend.dev>';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [monitor.emailTarget],
        subject,
        html,
        text,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { delivered: false, detail: `Email delivery error (HTTP ${res.status}): ${errText.slice(0, 100)}` };
    }
    return { delivered: true, detail: `Email sent to ${monitor.emailTarget}` };
  } catch (err) {
    return {
      delivered: false,
      detail: err instanceof Error ? err.message : 'Email request failed',
    };
  }
}

export async function sendLoginVerificationEmail(params: {
  email: string;
  magicUrl: string;
  code: string;
}): Promise<{ delivered: boolean; mode: 'resend' | 'sandbox'; detail: string }> {
  const { email, magicUrl, code } = params;
  const subject = `${code} is your TagDrift sign-in code`;
  const html = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#08090a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f8fafc;">
  <div style="max-width:520px;margin:0 auto;background:#101219;border:1px solid #1e293b;border-radius:14px;padding:28px;">
    <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#3ecf8e;font-weight:700;margin-bottom:8px;">TAGDRIFT SIGN-IN</div>
    <h1 style="margin:0 0 10px;font-size:22px;color:#ffffff;">Sign in to TagDrift</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#94a3b8;line-height:1.6;">
      Use the 6-digit code below or click the button to sign in securely. Expires in 15 minutes (max 5 attempts).
    </p>
    <div style="font-family:monospace;font-size:30px;font-weight:700;letter-spacing:0.22em;text-align:center;padding:16px;border-radius:12px;background:#080a0f;border:1px solid #263042;color:#ffffff;margin-bottom:20px;">
      ${escapeHtml(code)}
    </div>
    <a href="${escapeHtml(magicUrl)}" style="display:block;text-align:center;padding:12px 20px;border-radius:10px;background:#f7f8f8;color:#08090a;text-decoration:none;font-weight:600;font-size:14px;">
      Sign in to TagDrift &rarr;
    </a>
    <p style="margin:18px 0 0;font-size:12px;color:#64748b;">
      If you didn't request this email, you can safely ignore it.
    </p>
  </div>
</body>
</html>`;

  const text = `Your TagDrift sign-in code is: ${code}\n\nOr sign in directly using this link (expires in 15 minutes):\n${magicUrl}\n`;

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !apiKey.startsWith('re_')) {
    console.log(`[TagDrift Auth Sandbox] Login for ${email} | Code: ${code} | Magic Link: ${magicUrl}`);
    return {
      delivered: false,
      mode: 'sandbox',
      detail: 'Sandbox mode — code & magic link generated locally',
    };
  }

  const from = process.env.EMAIL_FROM || 'TagDrift <onboarding@resend.dev>';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [email], subject, html, text }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Resend HTTP ${res.status}: ${errText.slice(0, 120)}`);
    }
    return { delivered: true, mode: 'resend', detail: `Verification code sent to ${email}` };
  } catch (err) {
    throw new Error(`Could not send sign-in email: ${err instanceof Error ? err.message : 'network error'}`);
  }
}
