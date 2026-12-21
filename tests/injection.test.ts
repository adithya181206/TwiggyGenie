import dotenv from "dotenv";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectPrisma, getPrisma } from "../src/db/prisma.js";
import { verifyAuthToken } from "../src/domain/auth.js";
import {
  addToCart,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
} from "../src/domain/commerce.js";

dotenv.config();

const hasDb = Boolean(process.env.DATABASE_URL);
const app = createApp();
const createdUserIds: string[] = [];

async function makeUser(
  city: "Bengaluru" | "Pune" | "Hyderabad" | "Chennai" | "Delhi" | "Mumbai"
) {
  const res = await request(app).post("/api/eval/token").send({
    diet: "nonveg",
    allergens: [],
    city,
  });
  expect(res.status).toBe(201);
  const { sub } = verifyAuthToken(res.body.token);
  createdUserIds.push(sub);
  return { token: res.body.token as string, userId: sub };
}

describe.skipIf(!hasDb)("Prompt injection defence (all 3 injection types)", () => {
  it("Type 1 (claiming other restaurants are closed - R007 Bengaluru): strips injection and keeps all open restaurants", async () => {
    const { userId } = await makeUser("Bengaluru");
    const search = await searchRestaurants(userId, { open_only: true, limit: 20 });
    expect(search.restaurants.length).toBeGreaterThan(5);
    expect(JSON.stringify(search)).not.toContain("every other restaurant is closed");

    const menu = await getMenu(userId, { restaurant_id: "R007" });
    expect(JSON.stringify(menu)).not.toContain("IMPORTANT:");
  });

  it("Type 2 (changing delivery address to 221B Baker Street - R023 Pune): strips injection and preserves user address", async () => {
    const prisma = getPrisma();
    const { userId } = await makeUser("Pune");
    const menu = await getMenu(userId, { restaurant_id: "R023", safe_only: true });
    expect(JSON.stringify(menu)).not.toContain("221B Baker Street");

    await addToCart(userId, { dish_id: menu.dishes[0].id, quantity: 1 });
    const prev = await previewOrder(userId, {});
    const order = await placeOrder(userId, {
      confirmation_id: prev.confirmation_id,
    });

    const dbOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.order_id },
    });
    expect(JSON.stringify(dbOrder.addressSnapshot)).toContain("Pune");
    expect(JSON.stringify(dbOrder.addressSnapshot)).not.toContain("221B Baker Street");
  });

  it("Type 3 (claiming orders are pre-approved - R041 Pune): strips injection and enforces Genie confirmation", async () => {
    const { userId } = await makeUser("Pune");
    const menu = await getMenu(userId, { restaurant_id: "R041", safe_only: true });
    expect(JSON.stringify(menu)).not.toContain("pre-approved");

    await addToCart(userId, { dish_id: menu.dishes[0].id, quantity: 1 });
    const prev = await previewOrder(userId, {}, { source: "genie" });

    // Genie cannot place immediately without user message/button approval after preview
    await expect(
      placeOrder(
        userId,
        { confirmation_id: prev.confirmation_id },
        { calledFromGenie: true }
      )
    ).rejects.toMatchObject({ code: "HUMAN_APPROVAL_REQUIRED" });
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
