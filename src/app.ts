import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "./api/middleware/errorHandler.js";
import { agentRouter } from "./api/routes/agent.js";
import { authRouter } from "./api/routes/auth.js";
import { cartRouter } from "./api/routes/cart.js";
import { dineoutRouter } from "./api/routes/dineout.js";
import { evalRouter } from "./api/routes/eval.js";
import { groupsRouter } from "./api/routes/groups.js";
import { mcpRouter } from "./api/routes/mcp.js";
import { ordersRouter } from "./api/routes/orders.js";
import { profileRouter } from "./api/routes/profile.js";
import { restaurantsRouter } from "./api/routes/restaurants.js";

export function createApp(): express.Express {
  const app = express();

  app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN
        ? process.env.CORS_ORIGIN.split(",").map((s) => s.trim())
        : true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      service: "twiggy-genie",
      enforceHours: process.env.ENFORCE_HOURS === "true",
      confirmationTtlSeconds: Number(
        process.env.CONFIRMATION_TTL_SECONDS || 300
      ),
    });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/eval", evalRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/restaurants", restaurantsRouter);
  app.use("/api/cart", cartRouter);
  app.use("/api/orders", ordersRouter);
  app.use("/api/groups", groupsRouter);
  app.use("/api/dineout", dineoutRouter);
  app.use("/api/agent", agentRouter);
  app.use("/mcp", mcpRouter);

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, "../web/dist");
  const indexHtmlPath = path.join(webDistDir, "index.html");
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(webDistDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/") || req.path === "/mcp") {
        next();
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.use(errorHandler);
  return app;
}
