import crypto from "node:crypto";
import { z } from "zod";
import { getPrisma } from "../db/prisma.js";
import {
  checkDishSafety,
  DIET_TYPES,
  evaluateBudgetAndApproval,
  mergeAllergens,
  normalizeAllergens,
  sanitizeName,
  tightenDiet,
  type DietType,
} from "../safety/index.js";
import { getOrderStepDelayMs, orderEventsBus } from "../simulator/orderSimulator.js";
import { getUserContext } from "./auth.js";
import { calculateEtaMinutes } from "./cities.js";
import { DomainError } from "./errors.js";
import { isRestaurantOpenNow } from "./hours.js";

const GROUP_TX_OPTIONS = { maxWait: 15000, timeout: 30000 };

const CreateGroupSchema = z.object({
  title: z.string().trim().min(1).max(80).default("Group Food Order"),
  billing_mode: z.enum(["HOST_PAYS", "SPLIT_INDIVIDUAL"]).default("HOST_PAYS"),
  restaurant_id: z.string().trim().min(1).optional(),
});

const SetGroupRestaurantSchema = z.object({
  restaurant_id: z.string().trim().min(1).nullable(),
  clear_items: z.boolean().optional(),
});

const UpdateBillingModeSchema = z.object({
  billing_mode: z.enum(["HOST_PAYS", "SPLIT_INDIVIDUAL"]),
});

const PayShareSchema = z.object({
  participant_id: z.string().uuid(),
  extra_approval: z.boolean().optional(),
  payment_method: z.string().trim().max(60).optional(),
  payment_ref: z.string().trim().max(60).optional(),
});

const JoinGroupSchema = z.object({
  display_name: z.string().trim().min(1).max(50),
  diet: z.enum(DIET_TYPES).default("nonveg"),
  allergens: z.array(z.string()).default([]),
});

const AddGroupItemSchema = z.object({
  participant_id: z.string().uuid(),
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(0).max(20).default(1),
});

function computeGroupConstraints(
  participants: Array<{ diet: string; allergens: string[] }>
): { effectiveDiet: DietType; blockedAllergens: string[] } {
  let effectiveDiet: DietType = "nonveg";
  let blockedAllergens: string[] = [];
  for (const p of participants) {
    effectiveDiet = tightenDiet(effectiveDiet, p.diet as DietType);
    blockedAllergens = mergeAllergens(blockedAllergens, p.allergens);
  }
  return { effectiveDiet, blockedAllergens };
}

export async function createGroupSession(userId: string, rawInput: unknown) {
  const input = CreateGroupSchema.parse(rawInput ?? {});
  const ctx = await getUserContext(userId);
  const prisma = getPrisma();
  const shareCode = crypto.randomBytes(4).toString("hex").toUpperCase();

  let selectedRestId: string | null = null;
  if (input.restaurant_id) {
    const rest = await prisma.restaurant.findUnique({
      where: { id: input.restaurant_id },
    });
    if (!rest) {
      throw new DomainError(
        "NOT_FOUND",
        `Restaurant ${input.restaurant_id} not found.`
      );
    }
    if (!isRestaurantOpenNow(rest)) {
      throw new DomainError(
        "RESTAURANT_CLOSED",
        `${sanitizeName(rest.name)} is currently closed.`
      );
    }
    selectedRestId = rest.id;
  }

  const group = await prisma.$transaction(async (tx) => {
    const g = await tx.groupSession.create({
      data: {
        shareCode,
        title: input.title,
        ownerUserId: userId,
        restaurantId: selectedRestId,
        billingMode: input.billing_mode,
        status: "OPEN",
      },
    });
    await tx.groupParticipant.create({
      data: {
        groupId: g.id,
        displayName: `${ctx.user.name} (Host)`,
        diet: ctx.profile.diet,
        allergens: ctx.profile.allergens,
      },
    });
    return g;
  }, GROUP_TX_OPTIONS);

  return getGroupByShareCode(group.shareCode);
}

export async function listUserGroupSessions(userId: string) {
  const prisma = getPrisma();
  const rows = await prisma.groupSession.findMany({
    where: { ownerUserId: userId },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: {
      restaurant: true,
      participants: true,
      items: true,
    },
  });
  return rows.map((g) => ({
    id: g.id,
    share_code: g.shareCode,
    title: g.title,
    billing_mode: g.billingMode,
    status: g.status,
    order_id: g.orderId,
    restaurant_name: g.restaurant ? sanitizeName(g.restaurant.name) : null,
    participants_count: g.participants.length,
    total: g.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
    created_at: g.createdAt.toISOString(),
  }));
}

export async function getGroupByShareCode(shareCode: string) {
  const prisma = getPrisma();
  const group = await prisma.groupSession.findUnique({
    where: { shareCode: shareCode.toUpperCase() },
    include: {
      owner: {
        include: {
          addresses: { where: { isDefault: true }, take: 1 },
        },
      },
      restaurant: true,
      participants: { orderBy: { createdAt: "asc" } },
      items: {
        include: { dish: true, participant: true },
        orderBy: { id: "asc" },
      },
    },
  });

  if (!group) {
    throw new DomainError("NOT_FOUND", `Group session ${shareCode} not found.`);
  }

  const { effectiveDiet, blockedAllergens } = computeGroupConstraints(
    group.participants
  );

  const warnings: string[] = [];
  let total = 0;
  const formattedItems = group.items.map((item) => {
    const lineTotal = item.dish.price * item.quantity;
    total += lineTotal;
    const safety = checkDishSafety(
      item.dish,
      effectiveDiet,
      blockedAllergens
    );
    if (!safety.safe) {
      warnings.push(
        `${sanitizeName(item.dish.name)} (added by ${item.participant.displayName}) violates group constraints: ${safety.reasons.join("; ")}`
      );
    }
    return {
      id: item.id,
      dish_id: item.dishId,
      dish_name: sanitizeName(item.dish.name),
      participant_id: item.participantId,
      participant_name: item.participant.displayName,
      quantity: item.quantity,
      unit_price: item.dish.price,
      line_total: lineTotal,
      safe: safety.safe,
      blocked_reason: safety.safe ? null : safety.reasons.join("; "),
    };
  });

  const city = group.owner.addresses[0]?.city ?? "Bengaluru";

  const shareByParticipant = new Map<string, number>();
  for (const fi of formattedItems) {
    shareByParticipant.set(
      fi.participant_id,
      (shareByParticipant.get(fi.participant_id) ?? 0) + fi.line_total
    );
  }

  return {
    id: group.id,
    share_code: group.shareCode,
    title: group.title,
    billing_mode: group.billingMode as "HOST_PAYS" | "SPLIT_INDIVIDUAL",
    status: group.status,
    order_id: group.orderId,
    city,
    owner_user_id: group.ownerUserId,
    restaurant: group.restaurant
      ? {
          id: group.restaurant.id,
          name: sanitizeName(group.restaurant.name),
          city: group.restaurant.city,
          cuisine: group.restaurant.cuisine,
        }
      : null,
    effective_diet: effectiveDiet,
    blocked_allergens: blockedAllergens,
    participants: group.participants.map((p) => ({
      id: p.id,
      display_name: p.displayName,
      diet: p.diet,
      allergens: p.allergens,
      share_total: shareByParticipant.get(p.id) ?? 0,
      paid: Boolean(p.paidAt),
      paid_at: p.paidAt ? p.paidAt.toISOString() : null,
      payment_method: p.paymentMethod ?? null,
      payment_ref: p.paymentRef ?? null,
      individual_order_id: p.individualOrderId ?? null,
    })),
    items: formattedItems,
    total,
    needs_extra_approval: total > 2000,
    warnings,
  };
}

export async function updateGroupBillingMode(
  ownerUserId: string,
  shareCode: string,
  rawInput: unknown
) {
  const input = UpdateBillingModeSchema.parse(rawInput);
  const prisma = getPrisma();

  await prisma.$transaction(async (tx) => {
    const group = await tx.groupSession.findUnique({
      where: { shareCode: shareCode.toUpperCase() },
      include: { participants: true },
    });
    if (!group) throw new DomainError("NOT_FOUND", "Group session not found.");
    if (group.ownerUserId !== ownerUserId) {
      throw new DomainError(
        "FORBIDDEN",
        "Only the Smart Circle host can change the billing mode."
      );
    }
    if (group.status !== "OPEN") {
      throw new DomainError("CONFLICT", "This Smart Circle is already ordered.");
    }
    if (group.participants.some((p) => p.paidAt !== null)) {
      throw new DomainError(
        "CONFLICT",
        "Cannot switch billing mode after a member has already paid."
      );
    }

    await tx.groupSession.update({
      where: { id: group.id },
      data: { billingMode: input.billing_mode },
    });
  }, GROUP_TX_OPTIONS);

  return getGroupByShareCode(shareCode);
}

export async function payParticipantShare(
  shareCode: string,
  rawInput: unknown
) {
  const input = PayShareSchema.parse(rawInput);
  const prisma = getPrisma();
  const stepDelayMs = getOrderStepDelayMs();

  const result = await prisma.$transaction(async (tx) => {
    const group = await tx.groupSession.findUnique({
      where: { shareCode: shareCode.toUpperCase() },
      include: {
        participants: true,
        restaurant: true,
        items: { include: { dish: true } },
      },
    });
    if (!group) throw new DomainError("NOT_FOUND", "Group session not found.");
    if (group.status !== "OPEN") {
      throw new DomainError("CONFLICT", "Group order is already completed.");
    }
    if (group.billingMode !== "SPLIT_INDIVIDUAL") {
      throw new DomainError(
        "CONFLICT",
        "Switch Smart Circle billing mode to Individual Split Pay before paying an individual share."
      );
    }

    const participant = group.participants.find(
      (p) => p.id === input.participant_id
    );
    if (!participant) {
      throw new DomainError("NOT_FOUND", "Participant not in this Smart Circle.");
    }
    if (participant.paidAt) {
      throw new DomainError(
        "CONFLICT",
        `${participant.displayName} has already paid their share.`
      );
    }

    const myItems = group.items.filter(
      (i) => i.participantId === participant.id
    );
    if (!group.restaurant || myItems.length === 0) {
      throw new DomainError(
        "CART_EMPTY",
        "You have no items in this Smart Circle to pay for."
      );
    }
    if (!isRestaurantOpenNow(group.restaurant)) {
      throw new DomainError("RESTAURANT_CLOSED", "Restaurant is closed.");
    }

    const { effectiveDiet, blockedAllergens } = computeGroupConstraints(
      group.participants
    );

    let totalAmount = 0;
    let maxPrep = 0;
    for (const item of myItems) {
      const safety = checkDishSafety(
        item.dish,
        effectiveDiet,
        blockedAllergens
      );
      if (!safety.safe) {
        throw new DomainError(
          "ALLERGEN_VIOLATION",
          `Item ${sanitizeName(item.dish.name)} violates group constraints: ${safety.reasons.join("; ")}`
        );
      }
      totalAmount += item.dish.price * item.quantity;
      if (item.dish.prepMinutes > maxPrep) maxPrep = item.dish.prepMinutes;
    }

    if (totalAmount > 2000 && !input.extra_approval) {
      throw new DomainError(
        "EXTRA_APPROVAL_REQUIRED",
        "Share total exceeds ₹2,000; extra confirmation required."
      );
    }

    const ownerCtx = await getUserContext(group.ownerUserId);
    const etaMinutes = calculateEtaMinutes(
      maxPrep,
      group.restaurant.lat,
      group.restaurant.lng,
      ownerCtx.defaultAddress.lat,
      ownerCtx.defaultAddress.lng
    );

    const cart =
      (await tx.cart.findUnique({ where: { userId: group.ownerUserId } })) ??
      (await tx.cart.create({ data: { userId: group.ownerUserId } }));

    const conf = await tx.confirmation.create({
      data: {
        userId: group.ownerUserId,
        cartId: cart.id,
        cartVersion: cart.version,
        restaurantId: group.restaurant.id,
        itemsSnapshot: myItems.map((i) => ({
          dish_id: i.dishId,
          dish_name: sanitizeName(i.dish.name),
          quantity: i.quantity,
          unit_price: i.dish.price,
          line_total: i.dish.price * i.quantity,
        })),
        totalAmount,
        etaMinutes,
        needsExtraApproval: totalAmount > 2000,
        reasons: totalAmount > 2000 ? ["Share exceeds ₹2,000"] : [],
        source: "mcp",
        userApprovedAfterPreview: true,
        expiresAt: new Date(Date.now() + 60000),
        usedAt: new Date(),
      },
    });

    const now = new Date();
    const orderNumber = `TWG-SHR-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    const paymentNote = `Smart Circle individual share (₹${totalAmount}) paid by ${participant.displayName}${input.payment_method ? ` via ${input.payment_method}` : ""}${input.payment_ref ? ` (${input.payment_ref})` : ""}.`;

    const order = await tx.order.create({
      data: {
        orderNumber,
        userId: group.ownerUserId,
        restaurantId: group.restaurant.id,
        confirmationId: conf.id,
        addressSnapshot: {
          label: ownerCtx.defaultAddress.label,
          city: ownerCtx.defaultAddress.city,
          addressLine: ownerCtx.defaultAddress.addressLine,
          lat: ownerCtx.defaultAddress.lat,
          lng: ownerCtx.defaultAddress.lng,
        },
        status: "PLACED",
        totalAmount,
        etaMinutes,
        nextTransitionAt: new Date(now.getTime() + stepDelayMs),
        items: {
          create: myItems.map((i) => ({
            dishId: i.dishId,
            dishName: sanitizeName(i.dish.name),
            quantity: i.quantity,
            unitPrice: i.dish.price,
            lineTotal: i.dish.price * i.quantity,
          })),
        },
        events: {
          create: {
            status: "PLACED",
            note: paymentNote,
            createdAt: now,
          },
        },
      },
    });

    await tx.groupParticipant.update({
      where: { id: participant.id },
      data: {
        paidAt: now,
        paymentMethod: input.payment_method ?? "Twiggy Pay",
        paymentRef: input.payment_ref ?? `PAY-${Date.now().toString(36).toUpperCase()}`,
        individualOrderId: order.id,
      },
    });

    // Check if every participant with items has now paid
    const participantIdsWithItems = new Set(
      group.items.map((i) => i.participantId)
    );
    const unpaidRemain = group.participants.some(
      (p) =>
        p.id !== participant.id &&
        participantIdsWithItems.has(p.id) &&
        p.paidAt === null
    );
    if (!unpaidRemain) {
      await tx.groupSession.update({
        where: { id: group.id },
        data: { status: "ORDERED", orderId: order.id },
      });
    }

    return { order, ownerUserId: group.ownerUserId, paymentNote };
  }, GROUP_TX_OPTIONS);

  orderEventsBus.emitOrderUpdate({
    orderId: result.order.id,
    orderNumber: result.order.orderNumber,
    userId: result.ownerUserId,
    status: "PLACED",
    note: result.paymentNote,
    updatedAt: result.order.createdAt.toISOString(),
  });

  const groupState = await getGroupByShareCode(shareCode);
  return {
    order_id: result.order.id,
    order_number: result.order.orderNumber,
    paid_amount: result.order.totalAmount,
    eta_minutes: result.order.etaMinutes,
    group: groupState,
  };
}

export async function joinGroupSession(shareCode: string, rawInput: unknown) {
  const input = JoinGroupSchema.parse(rawInput);
  const prisma = getPrisma();
  const group = await prisma.groupSession.findUnique({
    where: { shareCode: shareCode.toUpperCase() },
  });
  if (!group) {
    throw new DomainError("NOT_FOUND", "Group session not found.");
  }
  if (group.status !== "OPEN") {
    throw new DomainError("CONFLICT", "This group order is already placed.");
  }

  const participant = await prisma.groupParticipant.create({
    data: {
      groupId: group.id,
      displayName: sanitizeName(input.display_name, 40),
      diet: input.diet,
      allergens: normalizeAllergens(input.allergens),
    },
  });

  const state = await getGroupByShareCode(group.shareCode);
  return { participant_id: participant.id, group: state };
}

export async function listGroupRestaurants(
  shareCode: string,
  query?: string
) {
  const state = await getGroupByShareCode(shareCode);
  const prisma = getPrisma();
  const restaurants = await prisma.restaurant.findMany({
    where: { city: state.city, isOpen: true },
    include: { dishes: true },
    orderBy: [{ rating: "desc" }, { name: "asc" }],
  });

  const q = query?.trim().toLowerCase() ?? "";
  const matched = restaurants
    .filter((r) => isRestaurantOpenNow(r))
    .map((r) => {
      const safeDishesCount = r.dishes.filter(
        (d) =>
          checkDishSafety(d, state.effective_diet, state.blocked_allergens)
            .safe
      ).length;
      return {
        id: r.id,
        name: sanitizeName(r.name),
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        price_band: r.priceBand,
        open_hours: r.openHours,
        safe_dishes_count: safeDishesCount,
        matchesQuery:
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.cuisine.toLowerCase().includes(q) ||
          r.dishes.some((d) => d.name.toLowerCase().includes(q)),
      };
    })
    .filter((r) => r.matchesQuery && r.safe_dishes_count > 0)
    .map(({ matchesQuery: _m, ...rest }) => rest);

  return {
    city: state.city,
    effective_diet: state.effective_diet,
    blocked_allergens: state.blocked_allergens,
    restaurants: matched,
  };
}

export async function setGroupRestaurant(
  shareCode: string,
  rawInput: unknown
) {
  const input = SetGroupRestaurantSchema.parse(rawInput);
  const prisma = getPrisma();

  await prisma.$transaction(async (tx) => {
    const group = await tx.groupSession.findUnique({
      where: { shareCode: shareCode.toUpperCase() },
      include: { items: true },
    });
    if (!group) throw new DomainError("NOT_FOUND", "Group session not found.");
    if (group.status !== "OPEN") {
      throw new DomainError("CONFLICT", "This Smart Circle is already placed.");
    }

    if (input.restaurant_id === null) {
      if (group.items.length > 0 && !input.clear_items) {
        throw new DomainError(
          "RESTAURANT_CONFLICT",
          "Clear existing cart items before switching restaurants."
        );
      }
      if (group.items.length > 0 && input.clear_items) {
        await tx.groupItem.deleteMany({ where: { groupId: group.id } });
      }
      await tx.groupSession.update({
        where: { id: group.id },
        data: { restaurantId: null },
      });
      return;
    }

    const rest = await tx.restaurant.findUnique({
      where: { id: input.restaurant_id },
    });
    if (!rest) {
      throw new DomainError(
        "NOT_FOUND",
        `Restaurant ${input.restaurant_id} not found.`
      );
    }
    if (!isRestaurantOpenNow(rest)) {
      throw new DomainError(
        "RESTAURANT_CLOSED",
        `${sanitizeName(rest.name)} is currently closed.`
      );
    }

    if (
      group.restaurantId &&
      group.restaurantId !== rest.id &&
      group.items.length > 0
    ) {
      if (!input.clear_items) {
        throw new DomainError(
          "RESTAURANT_CONFLICT",
          "Switching restaurants will clear current items in the Smart Circle cart."
        );
      }
      await tx.groupItem.deleteMany({ where: { groupId: group.id } });
    }

    await tx.groupSession.update({
      where: { id: group.id },
      data: { restaurantId: rest.id },
    });
  }, GROUP_TX_OPTIONS);

  return getGroupByShareCode(shareCode);
}

export async function searchGroupDishes(
  shareCode: string,
  query?: string,
  restaurantId?: string
) {
  const state = await getGroupByShareCode(shareCode);
  const prisma = getPrisma();
  const targetRestId = state.restaurant?.id ?? restaurantId;

  const dishes = await prisma.dish.findMany({
    where: targetRestId
      ? { restaurantId: targetRestId }
      : { restaurant: { city: state.city, isOpen: true } },
    include: { restaurant: true },
    orderBy: { rating: "desc" },
    take: targetRestId ? 80 : 600,
  });

  const q = query?.trim().toLowerCase() ?? "";
  const safeDishes = dishes
    .filter((d) => {
      if (!isRestaurantOpenNow(d.restaurant)) return false;
      if (
        q &&
        !d.name.toLowerCase().includes(q) &&
        !d.restaurant.name.toLowerCase().includes(q) &&
        !d.restaurant.cuisine.toLowerCase().includes(q)
      ) {
        return false;
      }
      return checkDishSafety(
        d,
        state.effective_diet,
        state.blocked_allergens
      ).safe;
    })
    .slice(0, targetRestId ? 50 : 25)
    .map((d) => ({
      id: d.id,
      name: sanitizeName(d.name),
      restaurant_id: d.restaurantId,
      restaurant_name: sanitizeName(d.restaurant.name),
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
    }));

  return {
    effective_diet: state.effective_diet,
    blocked_allergens: state.blocked_allergens,
    dishes: safeDishes,
  };
}

export async function addGroupItem(shareCode: string, rawInput: unknown) {
  const input = AddGroupItemSchema.parse(rawInput);
  const prisma = getPrisma();

  await prisma.$transaction(async (tx) => {
    const group = await tx.groupSession.findUnique({
      where: { shareCode: shareCode.toUpperCase() },
      include: { participants: true, items: true },
    });
    if (!group) throw new DomainError("NOT_FOUND", "Group session not found.");
    if (group.status !== "OPEN") {
      throw new DomainError("CONFLICT", "This group order is already placed.");
    }

    const participant = group.participants.find(
      (p) => p.id === input.participant_id
    );
    if (!participant) {
      throw new DomainError("NOT_FOUND", "Participant not in this group.");
    }

    if (input.quantity === 0) {
      await tx.groupItem.deleteMany({
        where: {
          groupId: group.id,
          participantId: participant.id,
          dishId: input.dish_id,
        },
      });
      const left = await tx.groupItem.count({ where: { groupId: group.id } });
      if (left === 0) {
        await tx.groupSession.update({
          where: { id: group.id },
          data: { restaurantId: null },
        });
      }
      return;
    }

    const dish = await tx.dish.findUnique({
      where: { id: input.dish_id },
      include: { restaurant: true },
    });
    if (!dish) throw new DomainError("NOT_FOUND", "Dish not found.");
    if (!isRestaurantOpenNow(dish.restaurant)) {
      throw new DomainError(
        "RESTAURANT_CLOSED",
        `${sanitizeName(dish.restaurant.name)} is closed.`
      );
    }

    const { effectiveDiet, blockedAllergens } = computeGroupConstraints(
      group.participants
    );
    const safety = checkDishSafety(dish, effectiveDiet, blockedAllergens);
    if (!safety.safe) {
      throw new DomainError(
        "ALLERGEN_VIOLATION",
        `Dish violates group diet/allergy rules (${effectiveDiet}, blocked: ${blockedAllergens.join(", ") || "none"}): ${safety.reasons.join("; ")}`
      );
    }

    if (
      group.restaurantId &&
      group.restaurantId !== dish.restaurantId &&
      group.items.length > 0
    ) {
      throw new DomainError(
        "RESTAURANT_CONFLICT",
        "Group order already uses another restaurant."
      );
    }

    await tx.groupItem.upsert({
      where: {
        groupId_participantId_dishId: {
          groupId: group.id,
          participantId: participant.id,
          dishId: dish.id,
        },
      },
      update: { quantity: input.quantity, unitPrice: dish.price },
      create: {
        groupId: group.id,
        participantId: participant.id,
        dishId: dish.id,
        quantity: input.quantity,
        unitPrice: dish.price,
      },
    });

    if (!group.restaurantId) {
      await tx.groupSession.update({
        where: { id: group.id },
        data: { restaurantId: dish.restaurantId },
      });
    }
  }, GROUP_TX_OPTIONS);

  return getGroupByShareCode(shareCode);
}

export async function placeGroupOrderAsOwner(
  ownerUserId: string,
  shareCode: string,
  extraApproval = false
) {
  const prisma = getPrisma();
  const ctx = await getUserContext(ownerUserId);
  const stepDelayMs = getOrderStepDelayMs();

  const placed = await prisma.$transaction(async (tx) => {
    const group = await tx.groupSession.findUnique({
      where: { shareCode: shareCode.toUpperCase() },
      include: {
        participants: true,
        restaurant: true,
        items: { include: { dish: true } },
      },
    });

    if (!group) throw new DomainError("NOT_FOUND", "Group session not found.");
    if (group.ownerUserId !== ownerUserId) {
      throw new DomainError(
        "FORBIDDEN",
        "Only the group order owner can confirm and place the order."
      );
    }
    if (group.status !== "OPEN") {
      throw new DomainError("CONFLICT", "Group order was already placed.");
    }
    if (!group.restaurant || group.items.length === 0) {
      throw new DomainError("CART_EMPTY", "Group cart is empty.");
    }
    if (!isRestaurantOpenNow(group.restaurant)) {
      throw new DomainError("RESTAURANT_CLOSED", "Restaurant is closed.");
    }

    const { effectiveDiet, blockedAllergens } = computeGroupConstraints(
      group.participants
    );

    let totalAmount = 0;
    let maxPrep = 0;
    for (const item of group.items) {
      const safety = checkDishSafety(
        item.dish,
        effectiveDiet,
        blockedAllergens
      );
      if (!safety.safe) {
        throw new DomainError(
          "ALLERGEN_VIOLATION",
          `Item ${sanitizeName(item.dish.name)} violates group constraints: ${safety.reasons.join("; ")}`
        );
      }
      totalAmount += item.dish.price * item.quantity;
      if (item.dish.prepMinutes > maxPrep) maxPrep = item.dish.prepMinutes;
    }

    const budgetEval = evaluateBudgetAndApproval({
      totalAmount,
      defaultBudget: ctx.profile.defaultBudget,
    });
    if (budgetEval.needsExtraApproval && !extraApproval) {
      throw new DomainError(
        "EXTRA_APPROVAL_REQUIRED",
        `Extra approval required: ${budgetEval.approvalReasons.join("; ")}`
      );
    }

    const etaMinutes = calculateEtaMinutes(
      maxPrep,
      group.restaurant.lat,
      group.restaurant.lng,
      ctx.defaultAddress.lat,
      ctx.defaultAddress.lng
    );

    const cart =
      (await tx.cart.findUnique({ where: { userId: ownerUserId } })) ??
      (await tx.cart.create({ data: { userId: ownerUserId } }));

    const conf = await tx.confirmation.create({
      data: {
        userId: ownerUserId,
        cartId: cart.id,
        cartVersion: cart.version,
        restaurantId: group.restaurant.id,
        itemsSnapshot: group.items.map((i) => ({
          dish_id: i.dishId,
          dish_name: sanitizeName(i.dish.name),
          quantity: i.quantity,
          unit_price: i.dish.price,
          line_total: i.dish.price * i.quantity,
        })),
        totalAmount,
        etaMinutes,
        needsExtraApproval: budgetEval.needsExtraApproval,
        reasons: budgetEval.approvalReasons,
        source: "mcp",
        userApprovedAfterPreview: true,
        expiresAt: new Date(Date.now() + 60000),
        usedAt: new Date(),
      },
    });

    const now = new Date();
    const orderNumber = `TWG-GRP-${Date.now().toString(36).toUpperCase()}`;
    const order = await tx.order.create({
      data: {
        orderNumber,
        userId: ownerUserId,
        restaurantId: group.restaurant.id,
        confirmationId: conf.id,
        addressSnapshot: {
          label: ctx.defaultAddress.label,
          city: ctx.defaultAddress.city,
          addressLine: ctx.defaultAddress.addressLine,
          lat: ctx.defaultAddress.lat,
          lng: ctx.defaultAddress.lng,
        },
        status: "PLACED",
        totalAmount,
        etaMinutes,
        nextTransitionAt: new Date(now.getTime() + stepDelayMs),
        items: {
          create: group.items.map((i) => ({
            dishId: i.dishId,
            dishName: sanitizeName(i.dish.name),
            quantity: i.quantity,
            unitPrice: i.dish.price,
            lineTotal: i.dish.price * i.quantity,
          })),
        },
        events: {
          create: {
            status: "PLACED",
            note: `Group order (${group.participants.length} participants) placed by host.`,
            createdAt: now,
          },
        },
      },
    });

    await tx.groupSession.update({
      where: { id: group.id },
      data: { status: "ORDERED", orderId: order.id },
    });

    return order;
  }, GROUP_TX_OPTIONS);

  orderEventsBus.emitOrderUpdate({
    orderId: placed.id,
    orderNumber: placed.orderNumber,
    userId: ownerUserId,
    status: "PLACED",
    note: "Group order placed by host.",
    updatedAt: placed.createdAt.toISOString(),
  });

  return { order_id: placed.id, order_number: placed.orderNumber };
}
