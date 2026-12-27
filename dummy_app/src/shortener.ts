import { randomBytes } from "node:crypto";
import type {
  AnalyticsStore,
  ClickEvent,
  LinkStore,
  RouteDefinition,
} from "./types.js";
import { DuplicateCodeError } from "./store.js";
import { sendJson } from "./server.js";

const CODE_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const AUTO_CODE_LENGTH = 6;
const MAX_GENERATE_ATTEMPTS = 100;
const CUSTOM_CODE_PATTERN = /^[a-zA-Z0-9_-]{3,32}$/;

export interface ShortenerRoutesOptions {
  generateCode?: () => string;
  now?: () => Date;
}

function defaultGenerateCode(): string {
  const bytes = randomBytes(AUTO_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < AUTO_CODE_LENGTH; i += 1) {
    const byte = bytes[i] ?? 0;
    code += CODE_ALPHABET.charAt(byte % CODE_ALPHABET.length);
  }
  return code;
}

function isValidHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function createShortenerRoutes(
  linkStore: LinkStore,
  analyticsStore: AnalyticsStore,
  options: ShortenerRoutesOptions = {},
): RouteDefinition[] {
  const generateCode = options.generateCode ?? defaultGenerateCode;
  const now = options.now ?? (() => new Date());

  return [
    {
      method: "POST",
      pattern: "/api/links",
      handler: async (ctx) => {
        let body: unknown;
        try {
          body = await ctx.readJsonBody<unknown>();
        } catch {
          sendJson(ctx.res, 400, { error: "Invalid JSON body" });
          return;
        }

        if (
          typeof body !== "object" ||
          body === null ||
          Array.isArray(body)
        ) {
          sendJson(ctx.res, 400, {
            error: "Request body must be a JSON object",
          });
          return;
        }

        const { url, customCode } = body as {
          url?: unknown;
          customCode?: unknown;
        };

        if (!isValidHttpUrl(url)) {
          sendJson(ctx.res, 400, {
            error: "Invalid url: must be a valid http or https URL",
          });
          return;
        }

        if (
          customCode !== undefined &&
          (typeof customCode !== "string" ||
            !CUSTOM_CODE_PATTERN.test(customCode))
        ) {
          sendJson(ctx.res, 400, {
            error:
              "Invalid customCode: must be 3-32 characters using letters, numbers, '_' or '-'",
          });
          return;
        }

        const createdAt = now().toISOString();

        if (typeof customCode === "string") {
          try {
            const record = linkStore.create({
              code: customCode,
              url,
              createdAt,
            });
            sendJson(ctx.res, 201, record);
            return;
          } catch (error) {
            if (error instanceof DuplicateCodeError) {
              sendJson(ctx.res, 409, {
                error: `Code '${customCode}' already exists`,
              });
              return;
            }
            throw error;
          }
        }

        for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt += 1) {
          const code = generateCode();
          try {
            const record = linkStore.create({ code, url, createdAt });
            sendJson(ctx.res, 201, record);
            return;
          } catch (error) {
            if (!(error instanceof DuplicateCodeError)) {
              throw error;
            }
          }
        }

        sendJson(ctx.res, 500, {
          error: "Failed to generate a unique short code",
        });
      },
    },
    {
      method: "GET",
      pattern: "/api/links",
      handler: (ctx) => {
        sendJson(ctx.res, 200, { links: linkStore.list() });
      },
    },
    {
      method: "GET",
      pattern: "/r/:code",
      handler: (ctx) => {
        const code = ctx.params.code ?? "";
        const link = linkStore.getByCode(code);
        if (!link) {
          sendJson(ctx.res, 404, { error: "Link not found" });
          return;
        }

        const event: ClickEvent = {
          code: link.code,
          timestamp: now().toISOString(),
        };
        const referer = ctx.req.headers.referer;
        if (typeof referer === "string" && referer.length > 0) {
          event.referrer = referer;
        }
        const userAgent = ctx.req.headers["user-agent"];
        if (typeof userAgent === "string" && userAgent.length > 0) {
          event.userAgent = userAgent;
        }
        analyticsStore.recordClick(event);

        ctx.res.statusCode = 302;
        ctx.res.setHeader("Location", link.url);
        ctx.res.end();
      },
    },
    {
      method: "DELETE",
      pattern: "/api/links/:code",
      handler: (ctx) => {
        const deleted = linkStore.delete(ctx.params.code ?? "");
        if (!deleted) {
          sendJson(ctx.res, 404, { error: "Link not found" });
          return;
        }
        ctx.res.statusCode = 204;
        ctx.res.end();
      },
    },
  ];
}
