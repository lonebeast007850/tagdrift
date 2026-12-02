import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { getDb, listDriftEvents, listMonitors, saveAudit } from '../db/database.js';
import { runSiteAudit } from '../engine/auditEngine.js';
import { decodeConsentMode, extractConsentParamsFromInput } from '../engine/consentDecoder.js';
import { fetchAndCheckRobots } from '../engine/robotsChecker.js';
import { extractSeoFromHtml } from '../engine/tagParser.js';
import { validatePublicUrl } from '../engine/urlGuard.js';

getDb();

const server = new McpServer({
  name: 'tagdrift',
  version: '1.0.0',
});

server.tool(
  'audit_website',
  'Run a live TagDrift revenue-killer audit on any public URL: detects GA4, GTM, Meta/TikTok pixels, Google Consent Mode v2 (gcd/gcs), CMPs, robots.txt/noindex leaks, and JS runtime errors.',
  {
    url: z.string().describe('Public website URL to audit, e.g. https://example.com'),
    mode: z.enum(['browser', 'fast']).optional().default('browser').describe('browser = headless Chromium beacon inspection, fast = ~1s HTTP scan'),
  },
  async ({ url, mode }) => {
    const report = await runSiteAudit(url, mode);
    saveAudit(report);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              auditId: report.id,
              url: report.finalUrl,
              score: report.score,
              grade: report.grade,
              scanMode: report.scanMode,
              summary: report.summary,
              tags: report.tags,
              cmpDetected: report.cmpDetected,
              consentMode: report.consentMode.decoded,
              robots: {
                blocksGooglebot: report.robots.blocksGooglebot,
                isNoindex: report.robots.isNoindex,
                metaRobots: report.robots.metaRobots,
                xRobotsTag: report.robots.xRobotsTag,
              },
              issues: report.issues,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  'decode_consent_mode',
  'Decode Google Consent Mode v2 gcd strings (e.g. 13p3p3p3p5, 13r3r3r3r5), gcs codes (G100-G111), or full GA4 /g/collect request URLs.',
  {
    input: z.string().describe('Raw gcd string, gcs code, or full GA4 collect URL'),
  },
  async ({ input }) => {
    const extracted = extractConsentParamsFromInput(input);
    const decoded = decodeConsentMode(extracted);
    return {
      content: [{ type: 'text', text: JSON.stringify(decoded, null, 2) }],
    };
  }
);

server.tool(
  'check_robots_noindex',
  'Fast check for accidental robots.txt Disallow: / blocks, <meta name="robots" content="noindex">, and X-Robots-Tag HTTP headers.',
  {
    url: z.string().describe('Public page URL to inspect'),
  },
  async ({ url }) => {
    const validated = await validatePublicUrl(url);
    const res = await fetch(validated.toString(), { redirect: 'follow' });
    const html = await res.text();
    const { metaRobots } = extractSeoFromHtml(html);
    const result = await fetchAndCheckRobots(
      new URL(res.url || validated.toString()),
      metaRobots,
      res.headers.get('x-robots-tag')
    );
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  'list_monitors_and_drift',
  'List all active TagDrift recurring monitors and the latest detected tracking/SEO drift events.',
  {},
  async () => {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              monitors: listMonitors(),
              recentDriftEvents: listDriftEvents(15),
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('TagDrift MCP server failed:', err);
  process.exit(1);
});
