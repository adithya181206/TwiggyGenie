import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "./api/middleware/errorHandler.js";
import { authRouter } from "./api/routes/auth.js";
import { evalRouter } from "./api/routes/eval.js";
import { profileRouter } from "./api/routes/profile.js";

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

  app.use(errorHandler);
  return app;
}
