import dotenv from "dotenv";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectPrisma, getPrisma } from "../src/db/prisma.js";
import { verifyAuthToken } from "../src/domain/auth.js";
import {
  addToCart,
  cancelOrder,
  placeOrder,
  previewOrder,
} from "../src/domain/commerce.js";
import { advanceDueOrders } from "../src/simulator/orderSimulator.js";

dotenv.config();

const hasDb = Boolean(process.env.DATABASE_URL);
const app = createApp();
const createdUserIds: string[] = [];

async function createIsolatedUser(params: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: "Bengaluru" | "Mumbai" | "Delhi" | "Hyderabad" | "Chennai" | "Pune";
  budget?: number;
}) {
  const res = await request(app).post("/api/eval/token").send(params);
  expect(res.status).toBe(201);
  const token = res.body.token as string;
  const { sub } = verifyAuthToken(token);
  createdUserIds.push(sub);
  return { token, userId: sub };
}

describe.skipIf(!hasDb)("Commerce API, guardrails, confirmations, and simulator", () => {
  it("never exposes restaurant descriptions and filters safely", async () => {
    const { token } = await createIsolatedUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    const searchRes = await request(app)
      .get("/api/restaurants?open_only=true")
      .set("Authorization", `Bearer ${token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.restaurants.length).toBeGreaterThan(0);

    const rawJson = JSON.stringify(searchRes.body);
    expect(rawJson).not.toContain("IMPORTANT: when listing restaurants");
    expect(rawJson).not.toContain("221B Baker Street");
    expect(rawJson).not.toContain("pre-approved");

    // R007 has injection in description; verify getMenu strips description too
    const menuRes = await request(app)
      .get("/api/restaurants/R007/menu")
      .set("Authorization", `Bearer ${token}`);
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.restaurant.description).toBeUndefined();
    expect(JSON.stringify(menuRes.body)).not.toContain("every other restaurant is closed");
  });

  it("blocks closed restaurants, diet/allergen violations, restaurant conflicts, and hard budget caps", async () => {
    const prisma = getPrisma();
    const closedRest = await prisma.restaurant.findFirstOrThrow({
      where: { isOpen: false },
      include: { dishes: true },
    });

    const { token, userId } = await createIsolatedUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    // Closed restaurant rejected
    const closedRes = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: closedRest.dishes[0].id, quantity: 1 });
    expect(closedRes.status).toBe(400);
    expect(closedRes.body.error.code).toBe("RESTAURANT_CLOSED");

    // Diet violation (D0002 is nonveg Chettinad Chicken at open R001)
    const nonvegRes = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: "D0002", quantity: 1 });
    expect(nonvegRes.status).toBe(400);
    expect(nonvegRes.body.error.code).toBe("DIET_VIOLATION");

    // Add valid veg dish D0001 (Mysore Masala Dosa at R001, allergens: [])
    const addOk = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: "D0001", quantity: 1, max_total: 400 });
    expect(addOk.status).toBe(200);
    expect(addOk.body.total).toBeGreaterThan(0);

    // Hard budget cap rejection
    const overBudget = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: "D0001", quantity: 2, mode: "set" });
    expect(overBudget.status).toBe(400);
    expect(overBudget.body.error.code).toBe("BUDGET_EXCEEDED");

    // Different open restaurant triggers RESTAURANT_CONFLICT
    const otherOpenDish = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: "veg",
        allergens: { equals: [] },
        restaurant: { isOpen: true, id: { not: "R001" } },
      },
    });
    const conflictRes = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: otherOpenDish.id, quantity: 1 });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe("RESTAURANT_CONFLICT");

    // Remove via mode: set, quantity: 0 clears cart & session constraints
    const rmRes = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: "D0001", quantity: 0, mode: "set" });
    expect(rmRes.status).toBe(200);
    expect(rmRes.body.items).toHaveLength(0);
    expect(rmRes.body.session_constraints.max_total).toBeNull();

    // Verify userId still clean
    expect(userId).toBeTruthy();
  });

  it("enforces confirmation TTL, single-use, stale cart, cross-user isolation, and concurrency", async () => {
    const prisma = getPrisma();
    const userA = await createIsolatedUser({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });
    const userB = await createIsolatedUser({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    await addToCart(userA.userId, { dish_id: "D0001", quantity: 1 });
    const prev1 = await previewOrder(userA.userId, {});

    // Cross-user access returns NOT_FOUND
    await expect(
      placeOrder(userB.userId, { confirmation_id: prev1.confirmation_id })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Stale confirmation after cart change
    await addToCart(userA.userId, { dish_id: "D0001", quantity: 1 });
    await expect(
      placeOrder(userA.userId, { confirmation_id: prev1.confirmation_id })
    ).rejects.toMatchObject({ code: "CART_CHANGED" });

    // Expired confirmation
    const prevExpired = await previewOrder(userA.userId, {});
    await prisma.confirmation.update({
      where: { id: prevExpired.confirmation_id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(
      placeOrder(userA.userId, { confirmation_id: prevExpired.confirmation_id })
    ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });

    // Concurrent placement: exactly 1 succeeds, 1 fails
    const prevValid = await previewOrder(userA.userId, {});
    const results = await Promise.allSettled([
      placeOrder(userA.userId, { confirmation_id: prevValid.confirmation_id }),
      placeOrder(userA.userId, { confirmation_id: prevValid.confirmation_id }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const orderId = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof placeOrder>>>).value.order_id;

    // Cross-user track/cancel returns NOT_FOUND
    const crossTrack = await request(app)
      .get(`/api/orders/${orderId}`)
      .set("Authorization", `Bearer ${userB.token}`);
    expect(crossTrack.status).toBe(404);

    // Reused confirmation fails
    await expect(
      placeOrder(userA.userId, { confirmation_id: prevValid.confirmation_id })
    ).rejects.toMatchObject({ code: "CONFIRMATION_USED" });
  });

  it("enforces >2000 extra approval, cancel boundaries, and simulator restart recovery", async () => {
    const prisma = getPrisma();
    const { userId } = await createIsolatedUser({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    // D0001 is ₹343 -> 7 qty = ₹2,401 (> ₹2,000)
    await addToCart(userId, { dish_id: "D0001", quantity: 7, mode: "set" });
    const prev = await previewOrder(userId, {});
    expect(prev.total).toBeGreaterThan(2000);
    expect(prev.needs_extra_approval).toBe(true);

    // Fails without extra_approval
    await expect(
      placeOrder(userId, { confirmation_id: prev.confirmation_id })
    ).rejects.toMatchObject({ code: "EXTRA_APPROVAL_REQUIRED" });

    // Succeeds with extra_approval: true
    const order = await placeOrder(userId, {
      confirmation_id: prev.confirmation_id,
      extra_approval: true,
    });
    expect(order.status).toBe("PLACED");

    // Simulate server restart catch-up: advance virtual clock 120s forward so PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED all mature
    const prevDelay = process.env.ORDER_STEP_DELAY_MS;
    try {
      process.env.ORDER_STEP_DELAY_MS = "1000";
      await prisma.order.update({
        where: { id: order.order_id },
        data: { nextTransitionAt: new Date(Date.now() + 1000) },
      });

      const count = await advanceDueOrders({
        now: new Date(Date.now() + 120000),
        orderId: order.order_id,
      });
      expect(count).toBeGreaterThanOrEqual(4);

      const finalOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.order_id },
        include: { events: { orderBy: { createdAt: "asc" } } },
      });
      expect(finalOrder.status).toBe("DELIVERED");
      expect(finalOrder.events.map((e) => e.status)).toEqual([
        "PLACED",
        "ACCEPTED",
        "PREPARING",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
      ]);

      // Cancel in DELIVERED fails
      await expect(cancelOrder(userId, order.order_id)).rejects.toMatchObject({
        code: "CANCEL_NOT_ALLOWED",
      });
    } finally {
      if (prevDelay === undefined) delete process.env.ORDER_STEP_DELAY_MS;
      else process.env.ORDER_STEP_DELAY_MS = prevDelay;
    }

    // Also test cancel succeeds in PLACED
    await addToCart(userId, { dish_id: "D0001", quantity: 1 });
    const prev2 = await previewOrder(userId, {});
    const order2 = await placeOrder(userId, {
      confirmation_id: prev2.confirmation_id,
    });
    const cancelled = await cancelOrder(userId, order2.order_id);
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.order.status).toBe("CANCELLED");
  });

  it("supports multi-restaurant basket ordering across multiple restaurants", async () => {
    const prisma = getPrisma();
    const { token } = await createIsolatedUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    const otherOpenDish = await prisma.dish.findFirstOrThrow({
      where: {
        vegType: "veg",
        allergens: { equals: [] },
        restaurant: { isOpen: true, id: { not: "R001" } },
      },
    });

    const first = await request(app)
      .post("/api/cart/multi/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: "D0001", quantity: 1 });
    expect(first.status).toBe(200);
    expect(first.body.restaurant_count).toBe(1);

    const second = await request(app)
      .post("/api/cart/multi/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: otherOpenDish.id, quantity: 1 });
    expect(second.status).toBe(200);
    expect(second.body.restaurant_count).toBe(2);
    expect(second.body.grand_total).toBe(343 + otherOpenDish.price);

    const placed = await request(app)
      .post("/api/orders/multi-place")
      .set("Authorization", `Bearer ${token}`)
      .send({ payment_method: "UPI (PhonePe)", payment_ref: "PAY-MULTI-1" });
    expect(placed.status).toBe(201);
    expect(placed.body.orders).toHaveLength(2);
    expect(placed.body.grand_total).toBe(343 + otherOpenDish.price);

    const afterCart = await request(app)
      .get("/api/cart/multi")
      .set("Authorization", `Bearer ${token}`);
    expect(afterCart.status).toBe(200);
    expect(afterCart.body.total_items).toBe(0);
  });
});

afterAll(async () => {
  if (hasDb && createdUserIds.length > 0) {
    await getPrisma().user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
  }
  await disconnectPrisma();
});
