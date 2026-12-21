import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createEvalUserToken } from "../../domain/auth.js";

export const evalRouter = Router();

const evalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: "RATE_LIMITED",
      message: "Too many eval token requests; please retry shortly.",
    },
  },
});

evalRouter.post("/token", evalLimiter, async (req, res, next) => {
  try {
    const { token } = await createEvalUserToken(req.body);
    res.status(201).json({ token });
  } catch (err) {
    next(err);
  }
});
