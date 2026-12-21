import { Router } from "express";
import { addToCart, clearCart, viewCart } from "../../domain/commerce.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

export const cartRouter = Router();

cartRouter.use(requireAuth);

cartRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const cart = await viewCart(req.auth!.userId);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

cartRouter.post("/items", async (req: AuthenticatedRequest, res, next) => {
  try {
    const cart = await addToCart(req.auth!.userId, req.body);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

cartRouter.delete("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const cart = await clearCart(req.auth!.userId);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});
