import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { Router } from "express";
import { createTwiggyMcpServer } from "../../mcp/server.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

interface McpSessionEntry {
  userId: string;
  server: McpServer;
  transport: StreamableHTTPServerTransport;
  lastUsedAt: number;
}

const sessions = new Map<string, McpSessionEntry>();

// Periodically prune idle MCP sessions (30 min TTL)
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;
const SESSION_IDLE_MS = 30 * 60 * 1000;
const pruneTimer = setInterval(() => {
  const cutoff = Date.now() - SESSION_IDLE_MS;
  for (const [sid, entry] of sessions.entries()) {
    if (entry.lastUsedAt < cutoff) {
      sessions.delete(sid);
      void entry.transport.close().catch(() => {});
      void entry.server.close().catch(() => {});
    }
  }
}, PRUNE_INTERVAL_MS);
pruneTimer.unref();

export const mcpRouter = Router();

mcpRouter.use(requireAuth);

mcpRouter.all("/", async (req: AuthenticatedRequest, res) => {
  const userId = req.auth!.userId;
  const isGenie = req.headers["x-twiggy-client"] === "genie";
  const sessionId = req.headers["mcp-session-id"] as string | undefined;

  try {
    if (sessionId) {
      const existing = sessions.get(sessionId);
      if (!existing || existing.userId !== userId) {
        res.status(404).json({
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message: "Invalid or unknown MCP session ID.",
          },
          id: null,
        });
        return;
      }
      existing.lastUsedAt = Date.now();
      await existing.transport.handleRequest(
        req as unknown as IncomingMessage,
        res,
        req.body
      );
      return;
    }

    if (req.method === "POST" && isInitializeRequest(req.body)) {
      const server = createTwiggyMcpServer({ userId, isGenie });
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => crypto.randomUUID(),
        onsessioninitialized: (sid) => {
          sessions.set(sid, {
            userId,
            server,
            transport,
            lastUsedAt: Date.now(),
          });
        },
      });

      transport.onclose = () => {
        if (transport.sessionId) {
          sessions.delete(transport.sessionId);
        }
        void server.close().catch(() => {});
      };

      await server.connect(transport);
      await transport.handleRequest(
        req as unknown as IncomingMessage,
        res,
        req.body
      );
      return;
    }

    // Stateless fallback for direct one-shot POST without session initialization
    if (req.method === "POST") {
      const server = createTwiggyMcpServer({ userId, isGenie });
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      await server.connect(transport);
      res.on("close", () => {
        void transport.close().catch(() => {});
        void server.close().catch(() => {});
      });
      await transport.handleRequest(
        req as unknown as IncomingMessage,
        res,
        req.body
      );
      return;
    }

    res.status(400).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Bad Request: missing mcp-session-id or initialization request.",
      },
      id: null,
    });
  } catch (err) {
    console.error("MCP endpoint error:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal server error" },
        id: null,
      });
    }
  }
});
