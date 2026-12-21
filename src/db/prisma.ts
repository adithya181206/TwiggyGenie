import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config();

declare global {
  // eslint-disable-next-line no-var
  var __twiggyPrisma: PrismaClient | undefined;
}

export function getPrisma(): PrismaClient {
  if (!globalThis.__twiggyPrisma) {
    globalThis.__twiggyPrisma = new PrismaClient({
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
