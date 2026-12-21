import { Router } from "express";
import { loginUser, signupUser } from "../../domain/auth.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

export const authRouter = Router();

authRouter.post("/signup", async (req, res, next) => {
  try {
    const result = await signupUser(req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const result = await loginUser(req.body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.get("/token-info", requireAuth, async (req: AuthenticatedRequest, res) => {
  res.json({
    userId: req.auth!.userId,
    isEval: req.auth!.isEval,
  });
});
