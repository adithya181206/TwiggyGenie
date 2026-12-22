import dotenv from "dotenv";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectPrisma, getPrisma } from "../src/db/prisma.js";
import { verifyAuthToken } from "../src/domain/auth.js";

dotenv.config();

const hasDb = Boolean(process.env.DATABASE_URL);
const app = createApp();
const createdUserIds: string[] = [];

describe.skipIf(!hasDb)("Dineout table booking and dietary safety", () => {
  it("lists Dineout venues with offers, creates safe booking, enforces user isolation, and cancels", async () => {
    const resA = await request(app).post("/api/eval/token").send({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });
    const resB = await request(app).post("/api/eval/token").send({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });
    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);

    const tokenA = resA.body.token as string;
    const tokenB = resB.body.token as string;
    createdUserIds.push(verifyAuthToken(tokenA).sub, verifyAuthToken(tokenB).sub);

    const venuesRes = await request(app)
      .get("/api/dineout/venues?open_only=true")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(venuesRes.status).toBe(200);
    expect(venuesRes.body.venues.length).toBeGreaterThan(0);

    const firstVenue = venuesRes.body.venues[0];
    expect(firstVenue.offer_label).toBeTruthy();
    expect(firstVenue.safe_dishes_count).toBeGreaterThan(0);

    // Closed restaurant booking rejected
    const closedRest = await getPrisma().restaurant.findFirstOrThrow({
      where: { isOpen: false },
    });
    const closedBook = await request(app)
      .post("/api/dineout/bookings")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        restaurant_id: closedRest.id,
        party_size: 2,
        booking_date: "2026-12-25",
        time_slot: "20:00",
      });
    expect(closedBook.status).toBe(400);
    expect(closedBook.body.error.code).toBe("RESTAURANT_CLOSED");

    // Valid booking for user A
    const bookRes = await request(app)
      .post("/api/dineout/bookings")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        restaurant_id: firstVenue.id,
        party_size: 4,
        booking_date: "2026-12-25",
        time_slot: firstVenue.available_slots[0],
        dietary_notes: "Window table",
      });
    expect(bookRes.status).toBe(201);
    expect(bookRes.body.booking_code).toMatch(/^DIN-/);
    expect(bookRes.body.dietary_notes).toContain("veg");
    expect(bookRes.body.dietary_notes).toContain("peanut");

    // Pre-order safe food for the reserved table
    const venueDishes = await getPrisma().dish.findMany({
      where: { restaurantId: firstVenue.id },
      orderBy: { price: "asc" },
    });
    const safeDish = venueDishes.find(
      (d) =>
        d.vegType === "veg" &&
        Array.isArray(d.allergens) &&
        !(d.allergens as string[]).includes("peanut"),
    );
    expect(safeDish).toBeTruthy();

    const preorderRes = await request(app)
      .post(`/api/dineout/bookings/${bookRes.body.id}/preorder`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        items: [{ dish_id: safeDish!.id, quantity: 2 }],
      });
    expect(preorderRes.status).toBe(200);
    expect(preorderRes.body.preorder_total).toBe(safeDish!.price * 2);
    expect(preorderRes.body.preorder_items).toHaveLength(1);
    expect(preorderRes.body.preorder_items[0].dish_id).toBe(safeDish!.id);
    expect(preorderRes.body.preorder_items[0].quantity).toBe(2);

    // Unsafe dish pre-order is blocked by diet/allergen rules
    const unsafeDish = venueDishes.find(
      (d) =>
        d.vegType !== "veg" ||
        (Array.isArray(d.allergens) && (d.allergens as string[]).includes("peanut")),
    );
    if (unsafeDish) {
      const blockedPreorder = await request(app)
        .post(`/api/dineout/bookings/${bookRes.body.id}/preorder`)
        .set("Authorization", `Bearer ${tokenA}`)
        .send({
          items: [{ dish_id: unsafeDish.id, quantity: 1 }],
        });
      expect(blockedPreorder.status).toBe(400);
    }

    // Cross-user pre-order fails with 404
    const crossPreorder = await request(app)
      .post(`/api/dineout/bookings/${bookRes.body.id}/preorder`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({
        items: [{ dish_id: safeDish!.id, quantity: 1 }],
      });
    expect(crossPreorder.status).toBe(404);

    // Cross-user cancellation fails with 404
    const crossCancel = await request(app)
      .post(`/api/dineout/bookings/${bookRes.body.id}/cancel`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossCancel.status).toBe(404);

    // Owner cancellation succeeds
    const ownerCancel = await request(app)
      .post(`/api/dineout/bookings/${bookRes.body.id}/cancel`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(ownerCancel.status).toBe(200);
    expect(ownerCancel.body.status).toBe("CANCELLED");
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
