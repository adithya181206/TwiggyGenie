import { Router } from "express";
import {
  getMenu,
  getTimeOfDaySuggestions,
  searchRestaurants,
} from "../../domain/commerce.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

export const restaurantsRouter = Router();

restaurantsRouter.use(requireAuth);

restaurantsRouter.get(
  "/suggestions",
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await getTimeOfDaySuggestions(req.auth!.userId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

restaurantsRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const q = req.query;
    const parseNum = (v: unknown) =>
      typeof v === "string" && v.trim() !== "" ? Number(v) : undefined;
    const parseBool = (v: unknown) =>
      v === "true" ? true : v === "false" ? false : undefined;
    const parseArr = (v: unknown) =>
      typeof v === "string" && v.trim() !== ""
        ? v.split(",").map((s) => s.trim())
        : Array.isArray(v)
          ? v.map(String)
          : undefined;

    const result = await searchRestaurants(req.auth!.userId, {
      query: typeof q.query === "string" ? q.query : undefined,
      cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
      veg_type: typeof q.veg_type === "string" ? q.veg_type : undefined,
      jain: parseBool(q.jain),
      max_price: parseNum(q.max_price),
      min_rating: parseNum(q.min_rating),
      max_eta: parseNum(q.max_eta),
      max_spice: parseNum(q.max_spice),
      min_spice: parseNum(q.min_spice),
      exclude_allergens: parseArr(q.exclude_allergens),
      open_only: parseBool(q.open_only),
      limit: parseNum(q.limit),
      offset: parseNum(q.offset),
      city: typeof q.city === "string" ? q.city : undefined,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

restaurantsRouter.get(
  "/:id/menu",
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const q = req.query;
      const parseNum = (v: unknown) =>
        typeof v === "string" && v.trim() !== "" ? Number(v) : undefined;
      const parseBool = (v: unknown) =>
        v === "true" ? true : v === "false" ? false : undefined;

      const result = await getMenu(req.auth!.userId, {
        restaurant_id: String(req.params.id),
        safe_only: parseBool(q.safe_only),
        max_price: parseNum(q.max_price),
        query: typeof q.query === "string" ? q.query : undefined,
        limit: parseNum(q.limit),
        offset: parseNum(q.offset),
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);
