import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { callMcpTool, MCP_TOOLS } from "./tools";

interface JsonRpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
}

export async function handleRpc(message: JsonRpc): Promise<JsonRpc | null> {
  if (!message.method) return { jsonrpc: "2.0", id: message.id ?? null, error: { code: -32600, message: "Invalid request" } };
  if (message.method === "notifications/initialized" || message.method === "initialized") return null;
  if (message.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id: message.id ?? null,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "control-playground", version: "0.4.0" },
      },
    };
  }
  if (message.method === "tools/list") {
    return { jsonrpc: "2.0", id: message.id ?? null, result: { tools: MCP_TOOLS } };
  }
  if (message.method === "tools/call") {
    const params = message.params ?? {};
    const name = String(params.name ?? "");
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    try {
      const result = await callMcpTool(name, args);
      return {
        jsonrpc: "2.0",
        id: message.id ?? null,
        result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] },
      };
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      return {
        jsonrpc: "2.0",
        id: message.id ?? null,
        result: { content: [{ type: "text", text }], isError: true },
      };
    }
  }
  if (message.method === "ping") {
    return { jsonrpc: "2.0", id: message.id ?? null, result: {} };
  }
  return { jsonrpc: "2.0", id: message.id ?? null, error: { code: -32601, message: `Method not found: ${message.method}` } };
}

export function encodeMessage(payload: unknown): string {
  const json = JSON.stringify(payload);
  return `Content-Length: ${Buffer.byteLength(json, "utf8")}\r\n\r\n${json}`;
}

export async function startStdioServer(): Promise<void> {
  let buffer = Buffer.alloc(0);
  process.stdin.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk as Buffer]);
    void drain();
  });

  async function drain(): Promise<void> {
    while (true) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd !== -1) {
        const header = buffer.subarray(0, headerEnd).toString("utf8");
        const match = /Content-Length:\s*(\d+)/i.exec(header);
        if (!match) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }
        const length = Number(match[1]);
        const start = headerEnd + 4;
        if (buffer.length < start + length) return;
        const body = buffer.subarray(start, start + length).toString("utf8");
        buffer = buffer.subarray(start + length);
        await dispatch(body);
        continue;
      }
      const nl = buffer.indexOf("\n");
      if (nl === -1) return;
      const line = buffer.subarray(0, nl).toString("utf8").trim();
      buffer = buffer.subarray(nl + 1);
      if (line) await dispatch(line);
    }
  }

  async function dispatch(body: string): Promise<void> {
    let message: JsonRpc;
    try {
      message = JSON.parse(body) as JsonRpc;
    } catch {
      process.stdout.write(encodeMessage({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }));
      return;
    }
    const response = await handleRpc(message);
    if (response) process.stdout.write(encodeMessage(response));
  }
}

function isDirectMcpInvocation(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  let resolved: string;
  try {
    resolved = realpathSync(entry);
  } catch {
    resolved = entry;
  }
  try {
    return resolved === fileURLToPath(import.meta.url);
  } catch {
    return /(?:^|[\\/])(?:mcp-server|control-playground-mcp)(?:\.(?:js|ts))?$/.test(resolved.replace(/\\/g, "/"));
  }
}

if (isDirectMcpInvocation()) {
  startStdioServer().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
