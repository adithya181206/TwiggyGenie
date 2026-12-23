import { Router } from "express";
import {
  deleteUserAddress,
  getUserContext,
  setDefaultUserAddress,
  updateUserProfile,
  upsertUserAddress,
} from "../../domain/auth.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

export const profileRouter = Router();

profileRouter.use(requireAuth);

profileRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const context = await getUserContext(req.auth!.userId);
    res.json(context);
  } catch (err) {
    next(err);
  }
});

profileRouter.patch("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const updated = await updateUserProfile(req.auth!.userId, req.body);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

profileRouter.put("/address", async (req: AuthenticatedRequest, res, next) => {
  try {
    const updated = await upsertUserAddress(req.auth!.userId, req.body);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

profileRouter.post(
  "/address/:id/default",
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await setDefaultUserAddress(
        req.auth!.userId,
        String(req.params.id)
      );
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

profileRouter.delete(
  "/address/:id",
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await deleteUserAddress(
        req.auth!.userId,
        String(req.params.id)
      );
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);
