import type { Readable, Writable } from "node:stream";
import type { CliDependencies } from "@gremlin961/sdo-cli";
import {
  SDO_MCP_TOOLS,
  executeSdoMcpTool,
  type McpToolCallResult,
  type McpToolDefinition,
  type SdoMcpToolName,
} from "./tools.js";

export const SUPPORTED_MCP_PROTOCOL_VERSIONS = [
  "2025-03-26",
  "2024-11-05",
] as const;

type SupportedMcpProtocolVersion =
  (typeof SUPPORTED_MCP_PROTOCOL_VERSIONS)[number];

const DEFAULT_MCP_PROTOCOL_VERSION: SupportedMcpProtocolVersion =
  SUPPORTED_MCP_PROTOCOL_VERSIONS[0];

const SERVER_NAME = "@sdo/mcp";
const SERVER_VERSION = "0.0.1";

const KNOWN_TOOL_NAMES: ReadonlySet<string> = new Set(
  SDO_MCP_TOOLS.map((tool) => tool.name),
);

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface SdoMcpServerOptions {
  defaultCwd?: string;
  cliDeps?: Omit<CliDependencies, "stdout" | "stderr" | "cwd">;
}

export interface SdoMcpServer {
  readonly name: string;
  readonly version: string;
  listTools(): McpToolDefinition[];
  callTool(
    name: string,
    args?: Record<string, unknown>,
  ): Promise<McpToolCallResult>;
  handleMessage(rawLine: string): Promise<JsonRpcResponse | null>;
}

const JSON_RPC_PARSE_ERROR = -32700;
const JSON_RPC_INVALID_REQUEST = -32600;
const JSON_RPC_METHOD_NOT_FOUND = -32601;
const JSON_RPC_INVALID_PARAMS = -32602;
const JSON_RPC_INTERNAL_ERROR = -32603;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rpcResult(
  id: string | number | null,
  result: unknown,
): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

function isSupportedProtocolVersion(
  value: unknown,
): value is SupportedMcpProtocolVersion {
  return (
    typeof value === "string" &&
    (SUPPORTED_MCP_PROTOCOL_VERSIONS as readonly string[]).includes(value)
  );
}

export function createSdoMcpServer(
  options: SdoMcpServerOptions = {},
): SdoMcpServer {
  const server: SdoMcpServer = {
    name: SERVER_NAME,
    version: SERVER_VERSION,

    listTools(): McpToolDefinition[] {
      return SDO_MCP_TOOLS.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      }));
    },

    async callTool(
      name: string,
      args?: Record<string, unknown>,
    ): Promise<McpToolCallResult> {
      if (!KNOWN_TOOL_NAMES.has(name)) {
        const payload = {
          ok: false,
          tool: name,
          error: `Unknown tool '${name}'`,
        };
        return {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: true,
        };
      }
      return executeSdoMcpTool(name as SdoMcpToolName, args, {
        ...(options.defaultCwd !== undefined
          ? { defaultCwd: options.defaultCwd }
          : {}),
        ...(options.cliDeps !== undefined ? { cliDeps: options.cliDeps } : {}),
      });
    },

    async handleMessage(rawLine: string): Promise<JsonRpcResponse | null> {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawLine);
      } catch {
        return rpcError(null, JSON_RPC_PARSE_ERROR, "Parse error");
      }

      if (!isPlainObject(parsed)) {
        return rpcError(null, JSON_RPC_INVALID_REQUEST, "Invalid Request");
      }

      const rawId = parsed["id"];
      let id: string | number | null = null;
      if (
        typeof rawId === "string" ||
        typeof rawId === "number" ||
        rawId === null
      ) {
        id = rawId;
      } else if (rawId !== undefined) {
        return rpcError(null, JSON_RPC_INVALID_REQUEST, "Invalid Request");
      }
      const isNotification = rawId === undefined;

      const method = parsed["method"];
      if (typeof method !== "string" || method.length === 0) {
        return isNotification
          ? null
          : rpcError(id, JSON_RPC_INVALID_REQUEST, "Invalid Request");
      }

      // JSON-RPC notifications never receive a response (including
      // notifications/initialized and any other MCP notification).
      if (isNotification || method.startsWith("notifications/")) {
        return null;
      }

      const rawParams = parsed["params"];
      if (rawParams !== undefined && !isPlainObject(rawParams)) {
        return rpcError(
          id,
          JSON_RPC_INVALID_PARAMS,
          "Invalid params: 'params' must be an object",
        );
      }
      const params = rawParams;

      switch (method) {
        case "initialize": {
          const requested = params?.["protocolVersion"];
          const protocolVersion: SupportedMcpProtocolVersion =
            isSupportedProtocolVersion(requested)
              ? requested
              : DEFAULT_MCP_PROTOCOL_VERSION;
          return rpcResult(id, {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: {
              name: server.name,
              version: server.version,
            },
          });
        }
        case "ping":
          return rpcResult(id, {});
        case "tools/list":
          return rpcResult(id, { tools: server.listTools() });
        case "tools/call": {
          const toolName = params?.["name"];
          if (typeof toolName !== "string" || toolName.length === 0) {
            return rpcError(
              id,
              JSON_RPC_INVALID_PARAMS,
              "Invalid params: 'name' must be a non-empty string",
            );
          }
          const rawArguments = params?.["arguments"];
          if (rawArguments !== undefined && !isPlainObject(rawArguments)) {
            return rpcError(
              id,
              JSON_RPC_INVALID_PARAMS,
              "Invalid params: 'arguments' must be an object",
            );
          }
          if (!KNOWN_TOOL_NAMES.has(toolName)) {
            return rpcError(
              id,
              JSON_RPC_INVALID_PARAMS,
              `Unknown tool '${toolName}'`,
            );
          }
          try {
            const result = await server.callTool(toolName, rawArguments);
            return rpcResult(id, result);
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            return rpcError(id, JSON_RPC_INTERNAL_ERROR, message);
          }
        }
        default:
          return rpcError(
            id,
            JSON_RPC_METHOD_NOT_FOUND,
            `Method not found: ${method}`,
          );
      }
    },
  };

  return server;
}

function writeOutput(output: Writable, text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    output.write(text, (error) => {
      if (error !== null && error !== undefined) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

export async function startStdioServer(
  server: SdoMcpServer,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  let buffer = "";

  const processLine = async (line: string): Promise<void> => {
    const normalized = line.endsWith("\r") ? line.slice(0, -1) : line;
    if (normalized.trim().length === 0) {
      return;
    }
    const response = await server.handleMessage(normalized);
    if (response !== null) {
      await writeOutput(output, `${JSON.stringify(response)}\n`);
    }
  };

  for await (const chunk of input) {
    const text =
      typeof chunk === "string"
        ? chunk
        : Buffer.isBuffer(chunk)
          ? chunk.toString("utf8")
          : String(chunk);
    buffer += text;
    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      await processLine(line);
      newlineIndex = buffer.indexOf("\n");
    }
  }

  if (buffer.length > 0) {
    await processLine(buffer);
  }
}
