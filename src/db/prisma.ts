import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config();

declare global {
  // eslint-disable-next-line no-var
  var __twiggyPrisma: PrismaClient | undefined;
}

function buildPooledDatabaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  if (raw.includes("connection_limit=")) return raw;
  const limit = Number(process.env.PRISMA_CONNECTION_LIMIT || 5);
  const sep = raw.includes("?") ? "&" : "?";
  return `${raw}${sep}connection_limit=${limit}&pool_timeout=20`;
}

export function getPrisma(): PrismaClient {
  if (!globalThis.__twiggyPrisma) {
    const url = buildPooledDatabaseUrl();
    globalThis.__twiggyPrisma = new PrismaClient({
      ...(url ? { datasources: { db: { url } } } : {}),
      log:
        process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return globalThis.__twiggyPrisma;
}

export async function disconnectPrisma(): Promise<void> {
  if (globalThis.__twiggyPrisma) {
    await globalThis.__twiggyPrisma.$disconnect();
    globalThis.__twiggyPrisma = undefined;
  }
}
