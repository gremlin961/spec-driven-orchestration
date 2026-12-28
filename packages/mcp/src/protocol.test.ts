import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import {
  FIXED_NOW,
  addMainChange,
  initCommittedRepo,
  type TempRepo,
} from "./__tests__/fixtures.js";
import {
  SDO_MCP_TOOLS,
  SUPPORTED_MCP_PROTOCOL_VERSIONS,
  createSdoMcpServer,
  startStdioServer,
  type JsonRpcResponse,
  type McpToolCallResult,
} from "./index.js";

const repos: TempRepo[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) {
    repo.cleanup();
  }
});

function committedRepo(): TempRepo {
  const repo = initCommittedRepo();
  repos.push(repo);
  return repo;
}

function parseResponses(output: string): JsonRpcResponse[] {
  return output
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as JsonRpcResponse);
}

describe("JSON-RPC 2.0 MCP protocol handshake and tool discovery", () => {
  it("completes initialize handshake and lists all 10 tools", async () => {
    const server = createSdoMcpServer();
    expect(server.name).toBe("@sdo/mcp");
    expect(server.version.length).toBeGreaterThan(0);
    expect(SUPPORTED_MCP_PROTOCOL_VERSIONS).toEqual([
      "2025-03-26",
      "2024-11-05",
    ]);

    const initialized = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    );
    expect(initialized).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "@sdo/mcp", version: server.version },
      },
    });

    const notification = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    );
    expect(notification).toBeNull();

    const listed = await server.handleMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    );
    expect(listed).not.toBeNull();
    expect(listed!.id).toBe(2);
    const result = listed!.result as {
      tools: Array<{
        name: string;
        description: string;
        inputSchema: Record<string, unknown>;
      }>;
    };
    expect(result.tools).toHaveLength(10);
    expect(result.tools.map((tool) => tool.name)).toEqual(
      SDO_MCP_TOOLS.map((tool) => tool.name),
    );
    for (const tool of result.tools) {
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.inputSchema["type"]).toBe("object");
      expect(typeof tool.inputSchema["properties"]).toBe("object");
    }
  });

  it("echoes supported protocol versions and defaults unsupported ones to 2025-03-26", async () => {
    const server = createSdoMcpServer();

    const legacy = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: "legacy",
        method: "initialize",
        params: { protocolVersion: "2024-11-05" },
      }),
    );
    expect((legacy!.result as { protocolVersion: string }).protocolVersion).toBe(
      "2024-11-05",
    );

    const unsupported = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: "future",
        method: "initialize",
        params: { protocolVersion: "2099-01-01" },
      }),
    );
    expect(
      (unsupported!.result as { protocolVersion: string }).protocolVersion,
    ).toBe("2025-03-26");

    const omitted = await server.handleMessage(
      JSON.stringify({ jsonrpc: "2.0", id: "default", method: "initialize" }),
    );
    expect(
      (omitted!.result as { protocolVersion: string }).protocolVersion,
    ).toBe("2025-03-26");
  });

  it("responds to ping with an empty result object", async () => {
    const server = createSdoMcpServer();
    const response = await server.handleMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 9, method: "ping" }),
    );
    expect(response).toEqual({ jsonrpc: "2.0", id: 9, result: {} });
  });
});

describe("JSON-RPC 2.0 error handling", () => {
  it("returns -32700 parse error for malformed JSON", async () => {
    const server = createSdoMcpServer();
    const response = await server.handleMessage("{not-json");
    expect(response).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: expect.objectContaining({ code: -32700 }),
    });
  });

  it("returns -32601 method not found for unknown methods", async () => {
    const server = createSdoMcpServer();
    const response = await server.handleMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 7, method: "resources/list" }),
    );
    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: 7,
      error: expect.objectContaining({ code: -32601 }),
    });
  });

  it("returns -32602 invalid params for malformed tools/call payloads", async () => {
    const server = createSdoMcpServer();

    const missingName = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {},
      }),
    );
    expect(missingName).toMatchObject({
      id: 1,
      error: expect.objectContaining({ code: -32602 }),
    });

    const badArguments = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "sdo_ready", arguments: [] },
      }),
    );
    expect(badArguments).toMatchObject({
      id: 2,
      error: expect.objectContaining({ code: -32602 }),
    });

    const unknownTool = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "sdo_unknown", arguments: {} },
      }),
    );
    expect(unknownTool).toMatchObject({
      id: 3,
      error: expect.objectContaining({ code: -32602 }),
    });

    const badParamsType = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: [],
      }),
    );
    expect(badParamsType).toMatchObject({
      id: 4,
      error: expect.objectContaining({ code: -32602 }),
    });
  });

  it("ignores blank lines and responds to valid requests after malformed input", async () => {
    const repo = committedRepo();
    const server = createSdoMcpServer({
      defaultCwd: repo.cwd,
      cliDeps: { now: () => FIXED_NOW },
    });
    expect(await server.handleMessage("   ")).toMatchObject({
      id: null,
      error: expect.objectContaining({ code: -32700 }),
    });
    // Stream-level recovery is verified in the PassThrough test below.
    const ping = await server.handleMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 5, method: "ping" }),
    );
    expect(ping).toEqual({ jsonrpc: "2.0", id: 5, result: {} });
  });
});

describe("tools/call over JSON-RPC", () => {
  it("returns MCP content and structuredContent for a read tool", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const server = createSdoMcpServer({
      defaultCwd: repo.cwd,
      cliDeps: { now: () => FIXED_NOW },
    });

    const response = await server.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: { name: "sdo_ready", arguments: { offline: true } },
      }),
    );
    expect(response).not.toBeNull();
    expect(response!.id).toBe(11);
    const result = response!.result as McpToolCallResult;
    expect(result.isError).toBeUndefined();
    expect(result.content[0]!.type).toBe("text");
    const parsed: unknown = JSON.parse(result.content[0]!.text);
    expect(parsed).toEqual(result.structuredContent);
    expect(
      (result.structuredContent as { forgeAvailable: boolean }).forgeAvailable,
    ).toBe(false);
  });
});

describe("startStdioServer over PassThrough streams", () => {
  it("handles chunked newline-delimited input, notifications, CRLF, and trailing partial lines in order", async () => {
    const repo = committedRepo();
    addMainChange(repo.cwd, { change: "alpha-ready" });
    const server = createSdoMcpServer({
      defaultCwd: repo.cwd,
      cliDeps: { now: () => FIXED_NOW },
    });

    const input = new PassThrough();
    const output = new PassThrough();
    let rawOutput = "";
    output.on("data", (chunk: Buffer | string) => {
      rawOutput += chunk.toString();
    });

    const payload = [
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05" },
      }),
      "",
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      JSON.stringify({ jsonrpc: "2.0", id: "p", method: "ping" }),
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "sdo_status",
          arguments: { offline: true, portfolio: "v0-wedge" },
        },
      }),
    ].join("\r\n");

    // Split mid-line and mid-UTF8-safe string across several chunks; omit the
    // trailing newline so the final buffered line is flushed on stream end.
    const chunkSize = 37;
    const finished = startStdioServer(server, input, output);
    for (let offset = 0; offset < payload.length; offset += chunkSize) {
      input.write(payload.slice(offset, offset + chunkSize));
    }
    input.end();
    await finished;

    const responses = parseResponses(rawOutput);
    expect(responses).toHaveLength(4);
    expect(responses.map((response) => response.id)).toEqual([1, "p", 2, 3]);
    expect(responses[0]!.result).toMatchObject({
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "@sdo/mcp" },
    });
    expect(responses[1]!.result).toEqual({});
    const toolsResult = responses[2]!.result as {
      tools: Array<{ name: string }>;
    };
    expect(toolsResult.tools).toHaveLength(10);
    const callResult = responses[3]!.result as McpToolCallResult;
    expect(callResult.isError).toBeUndefined();
    const parsedCall: unknown = JSON.parse(callResult.content[0]!.text);
    expect(parsedCall).toEqual(callResult.structuredContent);
  });

  it("keeps the stream alive after malformed JSON and returns consecutive error and success responses", async () => {
    const server = createSdoMcpServer();
    const input = new PassThrough();
    const output = new PassThrough();
    let rawOutput = "";
    output.on("data", (chunk: Buffer | string) => {
      rawOutput += chunk.toString();
    });

    const finished = startStdioServer(server, input, output);
    input.write("{broken json}\n");
    input.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "nope" })}\n`,
    );
    input.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping" })}\n`,
    );
    input.end();
    await finished;

    // Every output line must be strictly newline-delimited JSON-RPC with no logs.
    const lines = rawOutput.split("\n").filter((line) => line.length > 0);
    expect(lines).toHaveLength(3);
    const responses = lines.map((line) => JSON.parse(line) as JsonRpcResponse);
    expect(responses[0]).toMatchObject({
      id: null,
      error: expect.objectContaining({ code: -32700 }),
    });
    expect(responses[1]).toMatchObject({
      id: 2,
      error: expect.objectContaining({ code: -32601 }),
    });
    expect(responses[2]).toEqual({ jsonrpc: "2.0", id: 3, result: {} });
    for (const response of responses) {
      expect(response.jsonrpc).toBe("2.0");
    }
  });

  it("writes nothing to stdout for notifications only", async () => {
    const server = createSdoMcpServer();
    const input = new PassThrough();
    const output = new PassThrough();
    let rawOutput = "";
    output.on("data", (chunk: Buffer | string) => {
      rawOutput += chunk.toString();
    });

    const finished = startStdioServer(server, input, output);
    input.write(
      `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
    );
    input.end();
    await finished;
    expect(rawOutput).toBe("");
  });
});
