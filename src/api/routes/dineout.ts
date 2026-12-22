import { Router } from "express";
import {
  cancelDineoutBooking,
  createDineoutBooking,
  listDineoutBookings,
  listDineoutVenues,
  preorderDineoutFood,
} from "../../domain/dineout.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

export const dineoutRouter = Router();

dineoutRouter.use(requireAuth);

dineoutRouter.get("/venues", async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await listDineoutVenues(req.auth!.userId, {
      query: typeof req.query.query === "string" ? req.query.query : undefined,
      cuisine:
        typeof req.query.cuisine === "string" ? req.query.cuisine : undefined,
      open_only: req.query.open_only === "true",
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

dineoutRouter.get("/bookings", async (req: AuthenticatedRequest, res, next) => {
  try {
    const bookings = await listDineoutBookings(req.auth!.userId);
    res.json({ bookings });
  } catch (err) {
    next(err);
  }
});

dineoutRouter.post("/bookings", async (req: AuthenticatedRequest, res, next) => {
  try {
    const booking = await createDineoutBooking(req.auth!.userId, req.body);
    res.status(201).json(booking);
  } catch (err) {
    next(err);
  }
});

dineoutRouter.post(
  "/bookings/:id/preorder",
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await preorderDineoutFood(
        req.auth!.userId,
        String(req.params.id),
        req.body
      );
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

dineoutRouter.post(
  "/bookings/:id/cancel",
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await cancelDineoutBooking(
        req.auth!.userId,
        String(req.params.id)
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);
