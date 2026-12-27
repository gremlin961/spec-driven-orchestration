import {
  DuplicateCodeError,
  type AnalyticsStore,
  type ClickEvent,
  type CreateLinkInput,
  type LinkRecord,
  type LinkStore,
} from "./types.js";

export { DuplicateCodeError } from "./types.js";

function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function cloneRecord(record: LinkRecord): LinkRecord {
  return { code: record.code, url: record.url, createdAt: record.createdAt };
}

function cloneEvent(event: ClickEvent): ClickEvent {
  const copy: ClickEvent = { code: event.code, timestamp: event.timestamp };
  if (event.referrer !== undefined) copy.referrer = event.referrer;
  if (event.userAgent !== undefined) copy.userAgent = event.userAgent;
  return copy;
}

export class InMemoryLinkStore implements LinkStore {
  private readonly records = new Map<string, LinkRecord>();

  create(input: CreateLinkInput): LinkRecord {
    if (this.records.has(input.code)) {
      throw new DuplicateCodeError(input.code);
    }
    const record: LinkRecord = {
      code: input.code,
      url: input.url,
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    this.records.set(record.code, record);
    return cloneRecord(record);
  }

  getByCode(code: string): LinkRecord | null {
    const record = this.records.get(code);
    return record ? cloneRecord(record) : null;
  }

  list(): LinkRecord[] {
    return [...this.records.values()]
      .map(cloneRecord)
      .sort(
        (a, b) =>
          compareStrings(a.createdAt, b.createdAt) || compareStrings(a.code, b.code),
      );
  }

  delete(code: string): boolean {
    return this.records.delete(code);
  }
}

export class InMemoryAnalyticsStore implements AnalyticsStore {
  private readonly events: ClickEvent[] = [];

  recordClick(event: ClickEvent): void {
    this.events.push(cloneEvent(event));
  }

  getClicksForCode(code: string): ClickEvent[] {
    return this.events
      .map((event, index) => ({ event, index }))
      .filter(({ event }) => event.code === code)
      .sort(
        (a, b) =>
          compareStrings(a.event.timestamp, b.event.timestamp) || a.index - b.index,
      )
      .map(({ event }) => cloneEvent(event));
  }

  getAllClickCounts(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const event of this.events) {
      counts.set(event.code, (counts.get(event.code) ?? 0) + 1);
    }
    return counts;
  }
}
