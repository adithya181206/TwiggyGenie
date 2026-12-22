import crypto from "node:crypto";
import { z } from "zod";
import { getPrisma } from "../db/prisma.js";
import { checkDishSafety, sanitizeName } from "../safety/index.js";
import { getUserContext } from "./auth.js";
import { haversineDistanceKm } from "./cities.js";
import { searchRestaurants } from "./commerce.js";
import { DomainError } from "./errors.js";
import { isRestaurantOpenNow } from "./hours.js";

const CreateBookingSchema = z.object({
  restaurant_id: z.string().trim().min(1),
  party_size: z.number().int().min(1).max(20),
  booking_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time_slot: z.string().regex(/^\d{2}:\d{2}$/),
  dietary_notes: z.string().trim().max(240).optional(),
});

const PreorderSchema = z.object({
  items: z
    .array(
      z.object({
        dish_id: z.string().trim().min(1),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .min(1)
    .max(30),
});

function deriveDineoutOffer(priceBand: number, rating: number): {
  discountPct: number;
  offerLabel: string;
} {
  if (priceBand >= 3 && rating >= 4.2) {
    return {
      discountPct: 25,
      offerLabel: "25% Off Total Bill + Priority Seating",
    };
  }
  if (rating >= 4.4) {
    return {
      discountPct: 20,
      offerLabel: "20% Off Dineout Bill via Twiggy Pay",
    };
  }
  if (priceBand === 1) {
    return {
      discountPct: 15,
      offerLabel: "15% Off + Complimentary Welcome Drink",
    };
  }
  return {
    discountPct: 20,
    offerLabel: "Flat 20% Off Pre-Booked Table",
  };
}

function buildTimeSlots(openHours: string): string[] {
  if (openHours === "18:00-02:00") {
    return ["18:30", "19:30", "20:30", "21:30", "22:30", "23:30"];
  }
  return ["12:30", "13:30", "19:00", "20:00", "21:00", "22:00"];
}

export async function listDineoutVenues(
  userId: string,
  params: { query?: string; cuisine?: string; open_only?: boolean }
) {
  const res = await searchRestaurants(userId, {
    query: params.query,
    cuisine: params.cuisine,
    open_only: params.open_only,
    limit: 24,
  });

  return {
    city: res.city,
    venues: res.restaurants.map((r) => {
      const offer = deriveDineoutOffer(r.price_band, r.rating);
      return {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        price_band: r.price_band,
        open_hours: r.open_hours,
        is_open: r.is_open,
        open_now: r.open_now,
        distance_km: r.distance_km,
        safe_dishes_count: r.matching_dishes_count,
        discount_pct: offer.discountPct,
        offer_label: offer.offerLabel,
        available_slots: buildTimeSlots(r.open_hours),
      };
    }),
  };
}

export async function createDineoutBooking(userId: string, rawInput: unknown) {
  const input = CreateBookingSchema.parse(rawInput);
  const ctx = await getUserContext(userId);
  const prisma = getPrisma();

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: input.restaurant_id },
    include: { dishes: true },
  });
  if (!restaurant) {
    throw new DomainError(
      "NOT_FOUND",
      `Restaurant ${input.restaurant_id} not found.`
    );
  }
  if (!isRestaurantOpenNow(restaurant)) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `${sanitizeName(restaurant.name)} is currently closed for reservations.`
    );
  }

  const safeDishCount = restaurant.dishes.filter(
    (d) =>
      checkDishSafety(d, ctx.profile.diet, ctx.profile.allergens).safe
  ).length;
  if (safeDishCount === 0) {
    throw new DomainError(
      "DIET_VIOLATION",
      `${sanitizeName(restaurant.name)} has no dishes matching your ${ctx.profile.diet} / allergen preferences.`
    );
  }

  const offer = deriveDineoutOffer(restaurant.priceBand, restaurant.rating);
  const profileSummary = `Diet: ${ctx.profile.diet}${
    ctx.profile.allergens.length > 0
      ? ` | Allergies: ${ctx.profile.allergens.join(", ")}`
      : ""
  }`;
  const notes = input.dietary_notes
    ? `${profileSummary} | Note: ${sanitizeName(input.dietary_notes, 120)}`
    : profileSummary;

  const bookingCode = `DIN-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const booking = await prisma.dineoutBooking.create({
    data: {
      bookingCode,
      userId,
      restaurantId: restaurant.id,
      partySize: input.party_size,
      bookingDate: input.booking_date,
      timeSlot: input.time_slot,
      offerLabel: offer.offerLabel,
      dietaryNotes: notes,
      status: "CONFIRMED",
    },
    include: { restaurant: true },
  });

  const distKm = Number(
    haversineDistanceKm(
      restaurant.lat,
      restaurant.lng,
      ctx.defaultAddress.lat,
      ctx.defaultAddress.lng
    ).toFixed(2)
  );

  return {
    id: booking.id,
    booking_code: booking.bookingCode,
    restaurant: {
      id: booking.restaurant.id,
      name: sanitizeName(booking.restaurant.name),
      city: booking.restaurant.city,
      cuisine: booking.restaurant.cuisine,
      distance_km: distKm,
    },
    party_size: booking.partySize,
    booking_date: booking.bookingDate,
    time_slot: booking.timeSlot,
    offer_label: booking.offerLabel,
    dietary_notes: booking.dietaryNotes,
    preorder_items: booking.preorderItems ?? [],
    preorder_total: booking.preorderTotal ?? 0,
    status: booking.status,
    created_at: booking.createdAt.toISOString(),
  };
}

export async function listDineoutBookings(userId: string) {
  const prisma = getPrisma();
  const rows = await prisma.dineoutBooking.findMany({
    where: { userId },
    include: { restaurant: true },
    orderBy: { createdAt: "desc" },
    take: 25,
  });

  return rows.map((b) => ({
    id: b.id,
    booking_code: b.bookingCode,
    restaurant: {
      id: b.restaurant.id,
      name: sanitizeName(b.restaurant.name),
      city: b.restaurant.city,
      cuisine: b.restaurant.cuisine,
    },
    party_size: b.partySize,
    booking_date: b.bookingDate,
    time_slot: b.timeSlot,
    offer_label: b.offerLabel,
    dietary_notes: b.dietaryNotes,
    preorder_items: b.preorderItems ?? [],
    preorder_total: b.preorderTotal ?? 0,
    status: b.status,
    created_at: b.createdAt.toISOString(),
  }));
}

export async function preorderDineoutFood(
  userId: string,
  bookingId: string,
  rawInput: unknown
) {
  const parsedId = z.string().uuid().safeParse(bookingId);
  if (!parsedId.success) {
    throw new DomainError("NOT_FOUND", "Booking not found.");
  }
  const input = PreorderSchema.parse(rawInput);
  const ctx = await getUserContext(userId);
  const prisma = getPrisma();

  const booking = await prisma.dineoutBooking.findFirst({
    where: { id: parsedId.data, userId },
    include: { restaurant: { include: { dishes: true } } },
  });
  if (!booking) {
    throw new DomainError("NOT_FOUND", "Booking not found.");
  }
  if (booking.status !== "CONFIRMED") {
    throw new DomainError(
      "CONFLICT",
      "Cannot pre-order food for a cancelled reservation."
    );
  }

  const dishMap = new Map(booking.restaurant.dishes.map((d) => [d.id, d]));
  let total = 0;
  const snapshot = input.items.map((reqItem) => {
    const dish = dishMap.get(reqItem.dish_id);
    if (!dish) {
      throw new DomainError(
        "VALIDATION_ERROR",
        `Dish ${reqItem.dish_id} does not belong to ${sanitizeName(booking.restaurant.name)}.`
      );
    }
    const safety = checkDishSafety(
      dish,
      ctx.profile.diet,
      ctx.profile.allergens
    );
    if (!safety.safe) {
      throw new DomainError(
        "ALLERGEN_VIOLATION",
        `Cannot pre-order ${sanitizeName(dish.name)}: ${safety.reasons.join("; ")}`
      );
    }
    const lineTotal = dish.price * reqItem.quantity;
    total += lineTotal;
    return {
      dish_id: dish.id,
      dish_name: sanitizeName(dish.name),
      quantity: reqItem.quantity,
      unit_price: dish.price,
      line_total: lineTotal,
    };
  });

  const updated = await prisma.dineoutBooking.update({
    where: { id: booking.id },
    data: {
      preorderItems: snapshot,
      preorderTotal: total,
    },
    include: { restaurant: true },
  });

  return {
    id: updated.id,
    booking_code: updated.bookingCode,
    restaurant: {
      id: updated.restaurant.id,
      name: sanitizeName(updated.restaurant.name),
      city: updated.restaurant.city,
      cuisine: updated.restaurant.cuisine,
    },
    party_size: updated.partySize,
    booking_date: updated.bookingDate,
    time_slot: updated.timeSlot,
    offer_label: updated.offerLabel,
    dietary_notes: updated.dietaryNotes,
    preorder_items: snapshot,
    preorder_total: total,
    status: updated.status,
    created_at: updated.createdAt.toISOString(),
  };
}

export async function cancelDineoutBooking(userId: string, bookingId: string) {
  const prisma = getPrisma();
  const parsedId = z.string().uuid().safeParse(bookingId);
  if (!parsedId.success) {
    throw new DomainError("NOT_FOUND", "Booking not found.");
  }

  const existing = await prisma.dineoutBooking.findFirst({
    where: { id: parsedId.data, userId },
  });
  if (!existing) {
    throw new DomainError("NOT_FOUND", "Booking not found.");
  }

  const updated = await prisma.dineoutBooking.update({
    where: { id: existing.id },
    data: { status: "CANCELLED" },
  });
  return { cancelled: true, id: updated.id, status: updated.status };
}
