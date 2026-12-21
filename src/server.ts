import dotenv from "dotenv";
import { createApp } from "./app.js";
import { disconnectPrisma } from "./db/prisma.js";
import { assertJwtSecret } from "./domain/auth.js";

dotenv.config();

// Refuse to start without a configured JWT_SECRET
assertJwtSecret();

const port = Number(process.env.PORT || 3000);
const app = createApp();

const server = app.listen(port, () => {
  console.log(`Twiggy Genie server listening on http://localhost:${port}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await disconnectPrisma();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
