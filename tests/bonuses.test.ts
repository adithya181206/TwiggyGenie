import dotenv from "dotenv";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectPrisma, getPrisma } from "../src/db/prisma.js";
import { verifyAuthToken } from "../src/domain/auth.js";
import {
  getTimeOfDaySuggestions,
  getUsualOrders,
} from "../src/domain/commerce.js";
import {
  addGroupItem,
  createGroupSession,
  joinGroupSession,
  listGroupRestaurants,
  payParticipantShare,
  placeGroupOrderAsOwner,
  setGroupRestaurant,
  updateGroupBillingMode,
} from "../src/domain/groups.js";

dotenv.config();

const hasDb = Boolean(process.env.DATABASE_URL);
const app = createApp();
const createdUserIds: string[] = [];

describe.skipIf(!hasDb)("Phase 8 bonuses: group ordering, usuals, and time-of-day", () => {
  it("enforces combined diet and allergies across all group participants and owner-only confirm", async () => {
    const ownerRes = await request(app).post("/api/eval/token").send({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });
    const otherRes = await request(app).post("/api/eval/token").send({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const ownerId = verifyAuthToken(ownerRes.body.token).sub;
    const otherId = verifyAuthToken(otherRes.body.token).sub;
    createdUserIds.push(ownerId, otherId);

    const group = await createGroupSession(ownerId, { title: "Office Lunch" });
    expect(group.share_code).toBeTruthy();

    // Friend joins with stricter diet (veg) and peanut allergy
    const joined = await joinGroupSession(group.share_code, {
      display_name: "Riya",
      diet: "veg",
      allergens: ["peanut"],
    });
    expect(joined.group.effective_diet).toBe("veg");
    expect(joined.group.blocked_allergens).toContain("peanut");

    // Nonveg D0002 is blocked for the group even for the nonveg host
    await expect(
      addGroupItem(group.share_code, {
        participant_id: group.participants[0].id,
        dish_id: "D0002",
        quantity: 1,
      })
    ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION" });

    // Safe veg D0001 (allergens: []) succeeds
    const updated = await addGroupItem(group.share_code, {
      participant_id: joined.participant_id,
      dish_id: "D0001",
      quantity: 1,
    });
    expect(updated.total).toBe(343);

    // Non-owner cannot confirm/place
    await expect(
      placeGroupOrderAsOwner(otherId, group.share_code)
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Owner places group order
    const placed = await placeGroupOrderAsOwner(ownerId, group.share_code);
    expect(placed.order_id).toBeTruthy();

    // Owner's "usuals" now contains D0001, and time-of-day suggestions return safe city picks
    const usuals = await getUsualOrders(ownerId);
    expect(usuals.some((u) => u.dish_id === "D0001")).toBe(true);

    const tod = await getTimeOfDaySuggestions(ownerId);
    expect(tod.city).toBe("Bengaluru");
    expect(tod.suggestions.length).toBeGreaterThan(0);
  });

  it("supports Smart Circle individual split billing so members pay only their own share", async () => {
    const ownerRes = await request(app).post("/api/eval/token").send({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const ownerToken = ownerRes.body.token as string;
    const ownerId = verifyAuthToken(ownerToken).sub;
    createdUserIds.push(ownerId);

    const group = await createGroupSession(ownerId, {
      title: "Split Dinner",
      billing_mode: "HOST_PAYS",
    });
    expect(group.billing_mode).toBe("HOST_PAYS");

    // Browse city restaurants and pick a favourite restaurant for the Smart Circle
    const restList = await listGroupRestaurants(group.share_code);
    expect(restList.restaurants.length).toBeGreaterThan(0);
    const chosenRest = restList.restaurants.find((r) => r.id === "R001") ?? restList.restaurants[0];
    const withRest = await setGroupRestaurant(group.share_code, {
      restaurant_id: chosenRest.id,
    });
    expect(withRest.restaurant?.id).toBe(chosenRest.id);

    const switched = await updateGroupBillingMode(ownerId, group.share_code, {
      billing_mode: "SPLIT_INDIVIDUAL",
    });
    expect(switched.billing_mode).toBe("SPLIT_INDIVIDUAL");

    const friend = await joinGroupSession(group.share_code, {
      display_name: "Kiran",
      diet: "veg",
      allergens: [],
    });

    await addGroupItem(group.share_code, {
      participant_id: group.participants[0].id,
      dish_id: "D0001",
      quantity: 1,
    });
    const withBoth = await addGroupItem(group.share_code, {
      participant_id: friend.participant_id,
      dish_id: "D0001",
      quantity: 2,
    });
    expect(withBoth.total).toBe(343 * 3);

    // Friend pays only their share (2x = ₹686); circle stays OPEN until host pays too
    const friendPay = await payParticipantShare(group.share_code, {
      participant_id: friend.participant_id,
      payment_method: "UPI (Google Pay)",
      payment_ref: "PAY-TEST-1",
    });
    expect(friendPay.paid_amount).toBe(686);
    expect(friendPay.group.status).toBe("OPEN");

    // Host pays their own share (1x = ₹343); circle completes to ORDERED
    const hostPay = await payParticipantShare(group.share_code, {
      participant_id: group.participants[0].id,
      payment_method: "Card •••• 4242",
      payment_ref: "PAY-TEST-2",
    });
    expect(hostPay.paid_amount).toBe(343);
    expect(hostPay.group.status).toBe("ORDERED");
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
