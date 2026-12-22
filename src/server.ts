import dotenv from "dotenv";
import { createApp } from "./app.js";
import { disconnectPrisma } from "./db/prisma.js";
import { assertJwtSecret } from "./domain/auth.js";
import { warmCatalogCache } from "./domain/commerce.js";
import {
  startOrderSimulator,
  stopOrderSimulator,
} from "./simulator/orderSimulator.js";

dotenv.config();

// Refuse to start without a configured JWT_SECRET
assertJwtSecret();

const port = Number(process.env.PORT || 3000);
const app = createApp();

startOrderSimulator();
void warmCatalogCache().catch((err) => {
  console.warn("Catalog warm-up failed (will load on demand):", err);
});

const server = app.listen(port, () => {
  const addr = server.address();
  const actualPort =
    addr && typeof addr === "object" ? addr.port : port;
  process.env.INTERNAL_MCP_URL = `http://127.0.0.1:${actualPort}/mcp`;
  console.log(`Twiggy Genie server listening on http://localhost:${actualPort}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}, shutting down gracefully...`);
  stopOrderSimulator();
  server.close(async () => {
    await disconnectPrisma();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
