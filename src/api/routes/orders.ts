import { Router } from "express";
import {
  cancelOrder,
  getUsualOrders,
  listOrders,
  markGeniePreviewApproved,
  placeMultiRestaurantOrders,
  placeOrder,
  previewOrder,
  trackOrder,
} from "../../domain/commerce.js";
import { orderEventsBus } from "../../simulator/orderSimulator.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

ordersRouter.get("/stream", (req: AuthenticatedRequest, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const userId = req.auth!.userId;
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const unsubscribe = orderEventsBus.onUserOrderUpdate(userId, (payload) => {
    res.write(`event: order_update\ndata: ${JSON.stringify(payload)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(`: keepalive\n\n`);
  }, 25000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

ordersRouter.post("/preview", async (req: AuthenticatedRequest, res, next) => {
  try {
    const preview = await previewOrder(req.auth!.userId, req.body, {
      source: "mcp",
    });
    res.status(201).json(preview);
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/multi-place", async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await placeMultiRestaurantOrders(req.auth!.userId, req.body);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.body?.approve_from_ui === true && req.body?.confirmation_id) {
      await markGeniePreviewApproved(
        req.auth!.userId,
        String(req.body.confirmation_id)
      );
    }
    const paymentMethod =
      typeof req.body?.payment_method === "string"
        ? req.body.payment_method.slice(0, 40)
        : undefined;
    const paymentRef =
      typeof req.body?.payment_ref === "string"
        ? req.body.payment_ref.slice(0, 40)
        : undefined;
    const paymentNote = paymentMethod
      ? `Order placed via ${paymentMethod}${paymentRef ? ` (${paymentRef})` : ""}.`
      : undefined;
    const order = await placeOrder(req.auth!.userId, req.body, {
      paymentNote,
    });
    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const orders = await listOrders(req.auth!.userId);
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/usual", async (req: AuthenticatedRequest, res, next) => {
  try {
    const usuals = await getUsualOrders(req.auth!.userId);
    res.json({ usuals });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const order = await trackOrder(req.auth!.userId, String(req.params.id));
    res.json(order);
  } catch (err) {
    next(err);
  }
});

ordersRouter.post(
  "/:id/cancel",
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await cancelOrder(
        req.auth!.userId,
        String(req.params.id)
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);
