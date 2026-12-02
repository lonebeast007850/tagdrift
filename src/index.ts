import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { getDb } from './db/database.js';
import { detectLocalBrowserExecutable } from './engine/auditEngine.js';
import { startMonitorScheduler } from './engine/scheduler.js';

// Load local .env if present (Node 22+ built-in loadEnvFile)
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath);
  } catch {
    // ignore malformed .env lines
  }
}

const port = Number(process.env.PORT ?? 3456);
const explicitAppUrl =
  process.env.APP_URL?.trim().replace(/\/$/, '') ||
  process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/$/, '') ||
  (process.env.SPACE_HOST ? `https://${process.env.SPACE_HOST}` : undefined);
const appUrl = explicitAppUrl ?? `http://localhost:${port}`;

// Initialize SQLite database & recurring monitor scheduler
getDb();
const app = createApp(explicitAppUrl);
startMonitorScheduler(appUrl);

const browserExe = detectLocalBrowserExecutable();
console.log(`\n🟢 TagDrift Micro-SaaS running at ${appUrl}`);
console.log(`   Scanner Engine : ${browserExe ? `Playwright Chromium (${browserExe})` : 'Fast HTTP mode (no local Chromium found)'}`);
console.log(`   Email Alerts   : ${process.env.RESEND_API_KEY ? 'Resend LIVE' : 'Local Sandbox (add RESEND_API_KEY to .env for live emails)'}`);
console.log(`   Billing Mode   : ${process.env.STRIPE_SECRET_KEY ? 'Stripe LIVE' : '100% Free Open Access / Sandbox'}`);
console.log(`   Tools          : ${appUrl}/tools/gcd-decoder | ${appUrl}/tools/robots-checker | ${appUrl}/dashboard\n`);

serve({
  fetch: app.fetch,
  port,
});
