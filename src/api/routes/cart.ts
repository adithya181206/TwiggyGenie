import { Router } from "express";
import {
  addMultiCartItem,
  addToCart,
  clearCart,
  clearMultiCart,
  viewCart,
  viewMultiCart,
} from "../../domain/commerce.js";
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

cartRouter.get("/multi", async (req: AuthenticatedRequest, res, next) => {
  try {
    const multi = await viewMultiCart(req.auth!.userId);
    res.json(multi);
  } catch (err) {
    next(err);
  }
});

cartRouter.post("/multi/items", async (req: AuthenticatedRequest, res, next) => {
  try {
    const multi = await addMultiCartItem(req.auth!.userId, req.body);
    res.json(multi);
  } catch (err) {
    next(err);
  }
});

cartRouter.delete("/multi", async (req: AuthenticatedRequest, res, next) => {
  try {
    const multi = await clearMultiCart(req.auth!.userId);
    res.json(multi);
  } catch (err) {
    next(err);
  }
});
