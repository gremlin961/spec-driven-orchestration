import { sendJson } from "./server.js";
import type {
  AnalyticsStore,
  ClickEvent,
  LinkStats,
  LinkStore,
  RouteDefinition,
  TopLinkEntry,
} from "./types.js";

const DEFAULT_TOP_LIMIT = 10;
const MIN_TOP_LIMIT = 1;
const MAX_TOP_LIMIT = 100;
const INVALID_LIMIT_MESSAGE =
  "Query parameter 'limit' must be an integer between 1 and 100";

function utcDayKey(timestamp: string): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function aggregateStats(
  code: string,
  url: string,
  clicks: readonly ClickEvent[],
): LinkStats {
  const referrers = new Set<string>();
  const dayCounts = new Map<string, number>();

  for (const click of clicks) {
    if (typeof click.referrer === "string") {
      const trimmed = click.referrer.trim();
      if (trimmed.length > 0) {
        referrers.add(trimmed);
      }
    }

    const day = utcDayKey(click.timestamp);
    dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1);
  }

  const clicksByDay: Record<string, number> = {};
  for (const day of [...dayCounts.keys()].sort()) {
    clicksByDay[day] = dayCounts.get(day) ?? 0;
  }

  return {
    code,
    url,
    totalClicks: clicks.length,
    uniqueReferrers: referrers.size,
    clicksByDay,
  };
}

function parseLimit(rawLimit: string | null): number | null {
  if (rawLimit === null) {
    return DEFAULT_TOP_LIMIT;
  }
  if (!/^\d+$/.test(rawLimit)) {
    return null;
  }
  const parsed = Number(rawLimit);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_TOP_LIMIT ||
    parsed > MAX_TOP_LIMIT
  ) {
    return null;
  }
  return parsed;
}

export function createAnalyticsRoutes(
  linkStore: LinkStore,
  analyticsStore: AnalyticsStore,
): RouteDefinition[] {
  return [
    {
      method: "GET",
      pattern: "/api/links/:code/stats",
      handler: (ctx) => {
        const code = ctx.params.code ?? "";
        const link = linkStore.getByCode(code);
        if (!link) {
          sendJson(ctx.res, 404, { error: "Link not found" });
          return;
        }

        const clicks = analyticsStore.getClicksForCode(code);
        const stats = aggregateStats(link.code, link.url, clicks);
        sendJson(ctx.res, 200, stats);
      },
    },
    {
      method: "GET",
      pattern: "/api/analytics/top",
      handler: (ctx) => {
        const limit = parseLimit(ctx.query.get("limit"));
        if (limit === null) {
          sendJson(ctx.res, 400, { error: INVALID_LIMIT_MESSAGE });
          return;
        }

        const clickCounts = analyticsStore.getAllClickCounts();
        const entries: TopLinkEntry[] = linkStore.list().map((link) => ({
          code: link.code,
          url: link.url,
          totalClicks: clickCounts.get(link.code) ?? 0,
        }));

        entries.sort((a, b) => {
          if (b.totalClicks !== a.totalClicks) {
            return b.totalClicks - a.totalClicks;
          }
          if (a.code < b.code) {
            return -1;
          }
          if (a.code > b.code) {
            return 1;
          }
          return 0;
        });

        sendJson(ctx.res, 200, { items: entries.slice(0, limit) });
      },
    },
  ];
}
