import type { RobotsCheckResult } from '../types.js';
import { readTextLimited, safeFetch } from './urlGuard.js';

export function parseRobotsTxt(
  rawText: string,
  robotsUrl: string,
  statusCode: number | null,
  metaRobots: string | null,
  xRobotsTag: string | null
): RobotsCheckResult {
  const lines = rawText.split(/\r?\n/);
  const sitemaps: string[] = [];
  const disallowedRootPaths: string[] = [];

  let currentAgents: string[] = [];
  let blocksAllCrawlers = false;
  let blocksGooglebot = false;
  let allowsAllRoot = false;
  let allowsGooglebotRoot = false;

  for (const rawLine of lines) {
    const cleaned = rawLine.replace(/#.*$/, '').trim();
    if (!cleaned) continue;

    const colonIdx = cleaned.indexOf(':');
    if (colonIdx === -1) continue;
    const directive = cleaned.slice(0, colonIdx).trim().toLowerCase();
    const value = cleaned.slice(colonIdx + 1).trim();

    if (directive === 'sitemap' && value) {
      sitemaps.push(value);
      continue;
    }

    if (directive === 'user-agent') {
      const agent = value.toLowerCase();
      // If previous line wasn't user-agent, start a new group; simple robust grouping
      currentAgents.push(agent);
      continue;
    }

    if (directive === 'disallow' || directive === 'allow') {
      const appliesToAll = currentAgents.includes('*');
      const appliesToGoogle = currentAgents.some((a) => a === 'googlebot' || a === '*');
      const isRootRule = value === '/' || value === '/*';

      if (directive === 'disallow' && isRootRule) {
        if (appliesToAll) {
          blocksAllCrawlers = true;
          disallowedRootPaths.push(`User-agent: * -> Disallow: ${value}`);
        }
        if (appliesToGoogle) {
          blocksGooglebot = true;
          if (!appliesToAll) {
            disallowedRootPaths.push(`User-agent: Googlebot -> Disallow: ${value}`);
          }
        }
      }

      if (directive === 'allow' && (value === '/' || value === '/*')) {
        if (appliesToAll) allowsAllRoot = true;
        if (appliesToGoogle) allowsGooglebotRoot = true;
      }
    }
  }

  // Better grouping pass: evaluate each User-agent block independently so Allow in another block doesn't override
  const blocks = splitRobotsGroups(rawText);
  blocksAllCrawlers = false;
  blocksGooglebot = false;
  const rootDisallowDetails: string[] = [];

  for (const group of blocks) {
    const hasWildcard = group.agents.includes('*');
    const hasGooglebot = group.agents.includes('googlebot');
    const disallowsRoot = group.disallows.some((d) => d === '/' || d === '/*');
    const explicitlyAllowsRoot = group.allows.some((a) => a === '/' || a === '/*');

    if (disallowsRoot && !explicitlyAllowsRoot) {
      if (hasWildcard) {
        blocksAllCrawlers = true;
        rootDisallowDetails.push('User-agent: * has Disallow: /');
      }
      if (hasGooglebot) {
        blocksGooglebot = true;
        rootDisallowDetails.push('User-agent: Googlebot has Disallow: /');
      }
    }
  }

  // If Googlebot has its own non-blocking section, Googlebot is NOT blocked even if * is blocked
  const googlebotSpecific = blocks.filter((g) => g.agents.includes('googlebot'));
  if (googlebotSpecific.length > 0) {
    const gbBlocks = googlebotSpecific.some(
      (g) => g.disallows.some((d) => d === '/' || d === '/*') && !g.allows.some((a) => a === '/' || a === '/*')
    );
    blocksGooglebot = gbBlocks;
  } else {
    blocksGooglebot = blocksAllCrawlers;
  }

  void allowsAllRoot;
  void allowsGooglebotRoot;
  void disallowedRootPaths;

  const combinedMeta = `${metaRobots ?? ''} ${xRobotsTag ?? ''}`.toLowerCase();
  const isNoindex = /\bnoindex\b|\bnone\b/.test(combinedMeta);
  const isNofollow = /\bnofollow\b|\bnone\b/.test(combinedMeta);

  return {
    robotsUrl,
    reachable: statusCode !== null && statusCode >= 200 && statusCode < 400,
    statusCode,
    blocksAllCrawlers,
    blocksGooglebot,
    disallowedRootPaths: rootDisallowDetails,
    sitemaps: Array.from(new Set(sitemaps)).slice(0, 10),
    metaRobots,
    xRobotsTag,
    isNoindex,
    isNofollow,
    rawSnippet: rawText.slice(0, 1200),
  };
}

interface RobotsGroup {
  agents: string[];
  disallows: string[];
  allows: string[];
}

function splitRobotsGroups(rawText: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let seenRule = false;

  for (const rawLine of rawText.split(/\r?\n/)) {
    const cleaned = rawLine.replace(/#.*$/, '').trim();
    if (!cleaned) continue;
    const colonIdx = cleaned.indexOf(':');
    if (colonIdx === -1) continue;
    const directive = cleaned.slice(0, colonIdx).trim().toLowerCase();
    const value = cleaned.slice(colonIdx + 1).trim();

    if (directive === 'user-agent') {
      if (!current || seenRule) {
        current = { agents: [], disallows: [], allows: [] };
        groups.push(current);
        seenRule = false;
      }
      current.agents.push(value.toLowerCase());
    } else if (directive === 'disallow' && current) {
      seenRule = true;
      if (value) current.disallows.push(value);
    } else if (directive === 'allow' && current) {
      seenRule = true;
      if (value) current.allows.push(value);
    }
  }
  return groups;
}

export async function fetchAndCheckRobots(
  targetUrl: URL,
  metaRobots: string | null,
  xRobotsTag: string | null
): Promise<RobotsCheckResult> {
  const robotsUrl = `${targetUrl.origin}/robots.txt`;
  try {
    const { response: res } = await safeFetch(robotsUrl, {
      timeoutMs: 7000,
      maxRedirects: 3,
      headers: {
        'User-Agent': 'TagDriftBot/1.0 (+https://tagdrift.dev)',
      },
    });
    const text = res.ok ? await readTextLimited(res, 256 * 1024) : '';
    return parseRobotsTxt(text, robotsUrl, res.status, metaRobots, xRobotsTag);
  } catch {
    return parseRobotsTxt('', robotsUrl, null, metaRobots, xRobotsTag);
  }
}
