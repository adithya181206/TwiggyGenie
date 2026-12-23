import { Router } from "express";
import {
  addGroupItem,
  createGroupSession,
  getGroupByShareCode,
  joinGroupSession,
  listGroupRestaurants,
  listUserGroupSessions,
  payParticipantShare,
  placeGroupOrderAsOwner,
  searchGroupDishes,
  setGroupRestaurant,
  updateGroupBillingMode,
} from "../../domain/groups.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

export const groupsRouter = Router();

groupsRouter.post("/", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const group = await createGroupSession(req.auth!.userId, req.body);
    res.status(201).json(group);
  } catch (err) {
    next(err);
  }
});

groupsRouter.get("/", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const groups = await listUserGroupSessions(req.auth!.userId);
    res.json({ groups });
  } catch (err) {
    next(err);
  }
});

groupsRouter.get("/:shareCode", async (req, res, next) => {
  try {
    const group = await getGroupByShareCode(String(req.params.shareCode));
    res.json(group);
  } catch (err) {
    next(err);
  }
});

groupsRouter.post("/:shareCode/join", async (req, res, next) => {
  try {
    const result = await joinGroupSession(
      String(req.params.shareCode),
      req.body
    );
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

groupsRouter.get("/:shareCode/restaurants", async (req, res, next) => {
  try {
    const q = typeof req.query.query === "string" ? req.query.query : undefined;
    const result = await listGroupRestaurants(String(req.params.shareCode), q);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

groupsRouter.put("/:shareCode/restaurant", async (req, res, next) => {
  try {
    const group = await setGroupRestaurant(
      String(req.params.shareCode),
      req.body
    );
    res.json(group);
  } catch (err) {
    next(err);
  }
});

groupsRouter.get("/:shareCode/dishes", async (req, res, next) => {
  try {
    const q = typeof req.query.query === "string" ? req.query.query : undefined;
    const restaurantId =
      typeof req.query.restaurant_id === "string"
        ? req.query.restaurant_id
        : undefined;
    const result = await searchGroupDishes(
      String(req.params.shareCode),
      q,
      restaurantId
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

groupsRouter.post("/:shareCode/items", async (req, res, next) => {
  try {
    const result = await addGroupItem(String(req.params.shareCode), req.body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

groupsRouter.patch(
  "/:shareCode/billing-mode",
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const group = await updateGroupBillingMode(
        req.auth!.userId,
        String(req.params.shareCode),
        req.body
      );
      res.json(group);
    } catch (err) {
      next(err);
    }
  }
);

groupsRouter.post("/:shareCode/pay-share", async (req, res, next) => {
  try {
    const result = await payParticipantShare(
      String(req.params.shareCode),
      req.body
    );
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

groupsRouter.post(
  "/:shareCode/confirm",
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await placeGroupOrderAsOwner(
        req.auth!.userId,
        String(req.params.shareCode),
        req.body?.extra_approval === true
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);
