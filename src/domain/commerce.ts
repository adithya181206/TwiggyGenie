import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "../db/prisma.js";
import {
  checkDishSafety,
  deriveDishTags,
  evaluateBudgetAndApproval,
  mergeAllergens,
  normalizeAllergens,
  sanitizeName,
  tightenDiet,
  tightenMaxTotal,
  type DietType,
} from "../safety/index.js";
import {
  getOrderStepDelayMs,
  orderEventsBus,
  type OrderStatus,
} from "../simulator/orderSimulator.js";
import { getUserContext } from "./auth.js";
import {
  calculateEtaMinutes,
  calculateTravelMinutes,
  haversineDistanceKm,
  SUPPORTED_CITIES,
  type SupportedCity,
} from "./cities.js";
import { DomainError } from "./errors.js";
import { isRestaurantOpenNow } from "./hours.js";

const QUERY_STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "for",
  "me",
  "my",
  "with",
  "without",
  "and",
  "or",
  "in",
  "on",
  "of",
  "to",
  "at",
  "please",
  "something",
  "some",
  "food",
  "dish",
  "dishes",
  "meal",
  "menu",
  "items",
  "options",
  "order",
  "get",
  "want",
  "i",
  "am",
  "display",
  "show",
  "list",
  "find",
  "browse",
  "give",
  "near",
  "nearby",
  "around",
  "restaurant",
  "restaurants",
  "hotel",
  "hotels",
  "place",
  "places",
  "spot",
  "spots",
  "available",
  "open",
  "best",
  "top",
  "good",
  "city",
]);

export const SearchRestaurantsInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  cuisine: z.string().trim().max(60).optional(),
  veg_type: z.enum(["veg", "egg", "nonveg"]).optional(),
  jain: z.boolean().optional(),
  max_price: z.number().int().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta: z.number().int().positive().optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  exclude_allergens: z.array(z.string()).optional(),
  open_only: z.boolean().optional(),
  limit: z.number().int().min(1).max(25).optional(),
  offset: z.number().int().min(0).optional(),
  city: z.enum(SUPPORTED_CITIES).optional(),
});

export const GetMenuInputSchema = z.object({
  restaurant_id: z.string().trim().min(1),
  safe_only: z.boolean().optional(),
  max_price: z.number().int().positive().optional(),
  query: z.string().trim().max(120).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  offset: z.number().int().min(0).optional(),
});

export const AddToCartInputSchema = z.object({
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(["add", "set"]).default("add"),
  replace_dish_id: z.string().trim().min(1).optional(),
  max_total: z.number().int().positive().optional(),
  exclude_allergens: z.array(z.string()).optional(),
  replace_restaurant: z.boolean().optional(),
  diet_constraint: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
});

export const PreviewOrderInputSchema = z.object({
  max_total: z.number().int().positive().optional(),
});

export const PlaceOrderInputSchema = z.object({
  confirmation_id: z.string().uuid(),
  extra_approval: z.boolean().optional(),
});

export function getConfirmationTtlSeconds(): number {
  const raw = Number(process.env.CONFIRMATION_TTL_SECONDS);
  return Number.isFinite(raw) && raw > 0 ? raw : 300;
}

function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !QUERY_STOP_WORDS.has(w));
}

function matchesTokens(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const lower = haystack.toLowerCase();
  return tokens.every((t) => lower.includes(t));
}

function mapVegTypeToDiet(vegType?: "veg" | "egg" | "nonveg"): DietType | null {
  if (!vegType) return null;
  if (vegType === "veg") return "veg";
  if (vegType === "egg") return "eggetarian";
  return "nonveg";
}

const RESTAURANT_CATALOG_SELECT = {
  id: true,
  name: true,
  city: true,
  cuisine: true,
  lat: true,
  lng: true,
  rating: true,
  openHours: true,
  isOpen: true,
  priceBand: true,
  dishes: {
    orderBy: [{ rating: "desc" }, { price: "asc" }],
    select: {
      id: true,
      restaurantId: true,
      name: true,
      vegType: true,
      jainFriendly: true,
      spiceLevel: true,
      allergens: true,
      allergensKnown: true,
      price: true,
      prepMinutes: true,
      rating: true,
    },
  },
} satisfies Prisma.RestaurantSelect;

type RestaurantCatalogDish = {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergensKnown: boolean;
  price: number;
  prepMinutes: number;
  rating: number;
};

type RestaurantCatalogEntry = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  dishes: RestaurantCatalogDish[];
};

const cityCatalogCache = new Map<
  string,
  { expiresAt: number; data: RestaurantCatalogEntry[] }
>();
const restaurantByIdCache = new Map<
  string,
  { expiresAt: number; data: RestaurantCatalogEntry }
>();
const dishByIdCache = new Map<
  string,
  {
    expiresAt: number;
    data: RestaurantCatalogDish & { restaurant: RestaurantCatalogEntry };
  }
>();

function getCatalogTtlMs(): number {
  return process.env.VITEST ? 30_000 : 10 * 60_000;
}

function indexRestaurantEntry(
  entry: RestaurantCatalogEntry,
  expiresAt: number
): void {
  restaurantByIdCache.set(entry.id, { expiresAt, data: entry });
  for (const d of entry.dishes) {
    dishByIdCache.set(d.id, {
      expiresAt,
      data: { ...d, restaurant: entry },
    });
  }
}

export async function warmCatalogCache(): Promise<void> {
  const ttlMs = getCatalogTtlMs();
  if (ttlMs <= 0) return;

  const allRestaurants = await getPrisma().restaurant.findMany({
    select: RESTAURANT_CATALOG_SELECT,
  });

  const expiresAt = Date.now() + ttlMs;
  const byCity = new Map<string, RestaurantCatalogEntry[]>();
  for (const r of allRestaurants) {
    const list = byCity.get(r.city) ?? [];
    list.push(r);
    byCity.set(r.city, list);
    indexRestaurantEntry(r, expiresAt);
  }
  for (const [city, list] of byCity.entries()) {
    cityCatalogCache.set(city, { expiresAt, data: list });
  }
}

function getCachedRestaurant(restaurantId: string): RestaurantCatalogEntry | null {
  const cached = restaurantByIdCache.get(restaurantId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  return null;
}

function getCachedDishWithRestaurant(
  dishId: string
): (RestaurantCatalogDish & { restaurant: RestaurantCatalogEntry }) | null {
  const cached = dishByIdCache.get(dishId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  return null;
}

async function getRestaurantsByCity(
  city: SupportedCity
): Promise<RestaurantCatalogEntry[]> {
  const ttlMs = getCatalogTtlMs();
  const cached = cityCatalogCache.get(city);
  if (ttlMs > 0 && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const data = await getPrisma().restaurant.findMany({
    where: { city },
    select: RESTAURANT_CATALOG_SELECT,
  });

  if (ttlMs > 0) {
    const expiresAt = Date.now() + ttlMs;
    cityCatalogCache.set(city, { expiresAt, data });
    for (const r of data) {
      indexRestaurantEntry(r, expiresAt);
    }
  }
  return data;
}

export async function searchRestaurants(userId: string, rawInput: unknown) {
  const input = SearchRestaurantsInputSchema.parse(rawInput ?? {});
  const prisma = getPrisma();
  const [ctx, cart] = await Promise.all([
    getUserContext(userId),
    prisma.cart.findUnique({ where: { userId } }),
  ]);

  const targetCity: SupportedCity = input.city ?? ctx.defaultAddress.city;

  let effectiveDiet: DietType = tightenDiet(
    ctx.profile.diet,
    cart?.sessionDiet as DietType | null | undefined
  );
  const requestedDiet = mapVegTypeToDiet(input.veg_type);
  if (requestedDiet) {
    effectiveDiet = tightenDiet(effectiveDiet, requestedDiet);
  }
  if (input.jain) {
    effectiveDiet = "jain";
  }

  const effectiveAllergens = mergeAllergens(
    ctx.profile.allergens,
    cart?.sessionAllergens,
    input.exclude_allergens
  );

  const cityRestaurants = await getRestaurantsByCity(targetCity);
  const restaurants =
    input.min_rating !== undefined
      ? cityRestaurants.filter((r) => r.rating >= input.min_rating!)
      : cityRestaurants;

  const queryTokens = input.query ? tokenizeQuery(input.query) : [];
  const rawCuisine = input.cuisine?.trim().toLowerCase();
  const cuisineFilter =
    rawCuisine === "sweet" || rawCuisine === "sweets"
      ? "desserts"
      : rawCuisine;

  const results = [];

  for (const r of restaurants) {
    const openNow = isRestaurantOpenNow(r);
    if (input.open_only && !openNow) continue;

    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) {
      continue;
    }

    const distanceKm = Number(
      haversineDistanceKm(
        r.lat,
        r.lng,
        ctx.defaultAddress.lat,
        ctx.defaultAddress.lng
      ).toFixed(2)
    );
    const travelMinutes = calculateTravelMinutes(
      r.lat,
      r.lng,
      ctx.defaultAddress.lat,
      ctx.defaultAddress.lng
    );

    const restaurantNameMatches =
      queryTokens.length > 0 &&
      matchesTokens(`${r.name} ${r.cuisine}`, queryTokens);

    const matchingDishes = [];
    for (const d of r.dishes) {
      // Safety checks first (never bypassed)
      const safety = checkDishSafety(d, effectiveDiet, effectiveAllergens);
      if (!safety.safe) continue;

      // Explicit veg_type filter when user asked for specific type allowed by diet
      if (input.veg_type === "egg" && d.vegType !== "egg") continue;
      if (input.veg_type === "nonveg" && d.vegType !== "nonveg") continue;
      if (input.veg_type === "veg" && d.vegType !== "veg") continue;

      if (input.max_price !== undefined && d.price > input.max_price) continue;
      if (input.max_spice !== undefined && d.spiceLevel > input.max_spice)
        continue;
      if (input.min_spice !== undefined && d.spiceLevel < input.min_spice)
        continue;

      const etaMinutes = d.prepMinutes + travelMinutes;
      if (input.max_eta !== undefined && etaMinutes > input.max_eta) continue;

      const tags = deriveDishTags(r.cuisine, d.name);
      if (queryTokens.length > 0 && !restaurantNameMatches) {
        const dishHaystack = `${d.name} ${r.cuisine} ${r.name} ${tags.join(" ")}`;
        if (!matchesTokens(dishHaystack, queryTokens)) continue;
      }

      matchingDishes.push({
        id: d.id,
        name: sanitizeName(d.name),
        veg_type: d.vegType as "veg" | "egg" | "nonveg",
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        eta_minutes: etaMinutes,
        rating: d.rating,
        tags,
      });
    }

    if (matchingDishes.length === 0) continue;

    const minEta = Math.min(...matchingDishes.map((d) => d.eta_minutes));

    // Restaurant description is NEVER returned (prompt-injection defense)
    results.push({
      id: r.id,
      name: sanitizeName(r.name),
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      price_band: r.priceBand,
      open_hours: r.openHours,
      is_open: r.isOpen,
      open_now: openNow,
      distance_km: distanceKm,
      travel_minutes: travelMinutes,
      eta_minutes: minEta,
      matching_dishes_count: matchingDishes.length,
      matching_dishes: matchingDishes.slice(0, 5),
    });
  }

  results.sort((a, b) => {
    if (a.open_now !== b.open_now) return a.open_now ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.eta_minutes - b.eta_minutes;
  });

  const limit = input.limit ?? 10;
  const offset = input.offset ?? 0;
  const paged = results.slice(offset, offset + limit);

  return {
    city: targetCity,
    total: results.length,
    limit,
    offset,
    has_more: offset + paged.length < results.length,
    restaurants: paged,
  };
}

export async function getMenu(userId: string, rawInput: unknown) {
  const input = GetMenuInputSchema.parse(rawInput);
  const prisma = getPrisma();
  const [ctx, cart] = await Promise.all([
    getUserContext(userId),
    prisma.cart.findUnique({ where: { userId } }),
  ]);

  const restaurant =
    getCachedRestaurant(input.restaurant_id) ??
    (await prisma.restaurant.findUnique({
      where: { id: input.restaurant_id },
      select: RESTAURANT_CATALOG_SELECT,
    }));

  if (!restaurant) {
    throw new DomainError(
      "NOT_FOUND",
      `Restaurant ${input.restaurant_id} not found.`
    );
  }

  const effectiveDiet = tightenDiet(
    ctx.profile.diet,
    cart?.sessionDiet as DietType | null | undefined
  );
  const effectiveAllergens = mergeAllergens(
    ctx.profile.allergens,
    cart?.sessionAllergens
  );

  const openNow = isRestaurantOpenNow(restaurant);
  const travelMinutes = calculateTravelMinutes(
    restaurant.lat,
    restaurant.lng,
    ctx.defaultAddress.lat,
    ctx.defaultAddress.lng
  );
  const queryTokens = input.query ? tokenizeQuery(input.query) : [];

  const mappedDishes = [];
  for (const d of restaurant.dishes) {
    const safety = checkDishSafety(d, effectiveDiet, effectiveAllergens);
    if (input.safe_only && !safety.safe) continue;
    if (input.max_price !== undefined && d.price > input.max_price) continue;

    const tags = deriveDishTags(restaurant.cuisine, d.name);
    if (queryTokens.length > 0) {
      const hay = `${d.name} ${restaurant.cuisine} ${tags.join(" ")}`;
      if (!matchesTokens(hay, queryTokens)) continue;
    }

    mappedDishes.push({
      id: d.id,
      name: sanitizeName(d.name),
      veg_type: d.vegType as "veg" | "egg" | "nonveg",
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      allergens_known: d.allergensKnown,
      price: d.price,
      prep_minutes: d.prepMinutes,
      eta_minutes: d.prepMinutes + travelMinutes,
      rating: d.rating,
      tags,
      safe: safety.safe,
      blocked_reason: safety.safe ? null : safety.reasons.join("; "),
    });
  }

  const limit = input.limit ?? 10;
  const offset = input.offset ?? 0;
  const paged = mappedDishes.slice(offset, offset + limit);

  return {
    restaurant: {
      id: restaurant.id,
      name: sanitizeName(restaurant.name),
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      price_band: restaurant.priceBand,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      open_now: openNow,
      travel_minutes: travelMinutes,
    },
    effective_diet: effectiveDiet,
    blocked_allergens: effectiveAllergens,
    total: mappedDishes.length,
    limit,
    offset,
    has_more: offset + paged.length < mappedDishes.length,
    dishes: paged,
  };
}

async function buildSafeSuggestions(
  tx: Prisma.TransactionClient,
  restaurantId: string,
  city: SupportedCity,
  effectiveDiet: DietType,
  effectiveAllergens: string[]
): Promise<string[]> {
  const cachedRest = getCachedRestaurant(restaurantId);
  const sameRest =
    cachedRest?.dishes ??
    (await tx.dish.findMany({
      where: { restaurantId },
      orderBy: { rating: "desc" },
    }));

  const suggestions: string[] = [];
  for (const d of sameRest) {
    if (checkDishSafety(d, effectiveDiet, effectiveAllergens).safe) {
      suggestions.push(`${d.id}: ${sanitizeName(d.name)} (₹${d.price})`);
      if (suggestions.length >= 3) return suggestions;
    }
  }

  const cachedCityRests = cityCatalogCache.get(city);
  if (cachedCityRests && cachedCityRests.expiresAt > Date.now()) {
    for (const r of cachedCityRests.data) {
      if (!isRestaurantOpenNow(r)) continue;
      for (const d of r.dishes) {
        if (checkDishSafety(d, effectiveDiet, effectiveAllergens).safe) {
          suggestions.push(
            `${d.id}: ${sanitizeName(d.name)} at ${sanitizeName(r.name)} (₹${d.price})`
          );
          if (suggestions.length >= 3) return suggestions;
        }
      }
    }
    return suggestions;
  }

  const cityDishes = await tx.dish.findMany({
    where: {
      restaurant: { city, isOpen: true },
    },
    include: { restaurant: true },
    orderBy: { rating: "desc" },
    take: 60,
  });

  for (const d of cityDishes) {
    if (checkDishSafety(d, effectiveDiet, effectiveAllergens).safe) {
      suggestions.push(
        `${d.id}: ${sanitizeName(d.name)} at ${sanitizeName(d.restaurant.name)} (₹${d.price})`
      );
      if (suggestions.length >= 3) break;
    }
  }

  return suggestions;
}

type CartViewRestaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  openHours: string;
  isOpen: boolean;
};

type CartViewItemInput = {
  quantity: number;
  dish: {
    id: string;
    name: string;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    allergensKnown: boolean;
    price: number;
    prepMinutes: number;
  };
};

function buildCartViewData(params: {
  cartId: string | null;
  version: number;
  restaurant: CartViewRestaurant | null;
  items: CartViewItemInput[];
  sessionDiet: string | null;
  sessionAllergens: string[];
  sessionMaxTotal: number | null;
  ctx: Awaited<ReturnType<typeof getUserContext>>;
}) {
  const {
    cartId,
    version,
    restaurant,
    items: rawItems,
    sessionDiet,
    sessionAllergens,
    sessionMaxTotal,
    ctx,
  } = params;

  if (rawItems.length === 0 || !restaurant) {
    return {
      cart_id: cartId,
      version,
      restaurant: null,
      items: [],
      total: 0,
      eta_minutes: null,
      session_constraints: {
        diet: sessionDiet,
        allergens: sessionAllergens,
        max_total: sessionMaxTotal,
      },
      warnings: [],
    };
  }

  const effectiveDiet = tightenDiet(
    ctx.profile.diet,
    sessionDiet as DietType | null | undefined
  );
  const effectiveAllergens = mergeAllergens(
    ctx.profile.allergens,
    sessionAllergens
  );

  const openNow = isRestaurantOpenNow(restaurant);
  const maxPrep = Math.max(...rawItems.map((i) => i.dish.prepMinutes));
  const etaMinutes = calculateEtaMinutes(
    maxPrep,
    restaurant.lat,
    restaurant.lng,
    ctx.defaultAddress.lat,
    ctx.defaultAddress.lng
  );

  const warnings: string[] = [];
  if (!openNow) {
    warnings.push(
      `${sanitizeName(restaurant.name)} is currently closed and cannot take orders.`
    );
  }

  const sortedItems = [...rawItems].sort((a, b) =>
    a.dish.id.localeCompare(b.dish.id)
  );
  let total = 0;
  const items = sortedItems.map((item) => {
    const lineTotal = item.dish.price * item.quantity;
    total += lineTotal;

    const safety = checkDishSafety(
      item.dish,
      effectiveDiet,
      effectiveAllergens
    );
    if (!safety.safe) {
      warnings.push(
        `${sanitizeName(item.dish.name)} violates safety constraints: ${safety.reasons.join("; ")}`
      );
    }

    return {
      dish_id: item.dish.id,
      name: sanitizeName(item.dish.name),
      veg_type: item.dish.vegType as "veg" | "egg" | "nonveg",
      jain_friendly: item.dish.jainFriendly,
      spice_level: item.dish.spiceLevel,
      allergens: item.dish.allergens,
      quantity: item.quantity,
      unit_price: item.dish.price,
      line_total: lineTotal,
      prep_minutes: item.dish.prepMinutes,
    };
  });

  const budgetEval = evaluateBudgetAndApproval({
    totalAmount: total,
    hardMaxTotal: sessionMaxTotal,
    defaultBudget: ctx.profile.defaultBudget,
  });
  if (budgetEval.hardExceeded && budgetEval.hardReason) {
    warnings.push(budgetEval.hardReason);
  }
  for (const reason of budgetEval.approvalReasons) {
    if (!warnings.includes(reason)) warnings.push(reason);
  }

  return {
    cart_id: cartId,
    version,
    restaurant: {
      id: restaurant.id,
      name: sanitizeName(restaurant.name),
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.isOpen,
      open_now: openNow,
    },
    items,
    total,
    eta_minutes: etaMinutes,
    session_constraints: {
      diet: effectiveDiet,
      allergens: effectiveAllergens,
      max_total: sessionMaxTotal,
    },
    warnings,
  };
}

async function formatCartView(
  client: Prisma.TransactionClient | ReturnType<typeof getPrisma>,
  userId: string
) {
  const [ctx, cart] = await Promise.all([
    getUserContext(userId),
    client.cart.findUnique({
      where: { userId },
      include: {
        restaurant: true,
        items: {
          include: { dish: true },
          orderBy: { dishId: "asc" },
        },
      },
    }),
  ]);

  return buildCartViewData({
    cartId: cart?.id ?? null,
    version: cart?.version ?? 1,
    restaurant: cart?.restaurant ?? null,
    items: cart?.items ?? [],
    sessionDiet: cart?.sessionDiet ?? null,
    sessionAllergens: cart?.sessionAllergens ?? [],
    sessionMaxTotal: cart?.sessionMaxTotal ?? null,
    ctx,
  });
}

export async function viewCart(userId: string) {
  return formatCartView(getPrisma(), userId);
}

const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

export async function clearCart(userId: string) {
  const prisma = getPrisma();
  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: null,
        sessionAllergens: [],
        sessionMaxTotal: null,
        sessionDiet: null,
        version: { increment: 1 },
      },
    });
  }, TX_OPTIONS);

  return formatCartView(prisma, userId);
}

export async function addToCart(userId: string, rawInput: unknown) {
  const input = AddToCartInputSchema.parse(rawInput);
  const prisma = getPrisma();
  const ctx = await getUserContext(userId);
  const cachedDish =
    input.quantity > 0 ? getCachedDishWithRestaurant(input.dish_id) : null;

  return prisma.$transaction(async (tx) => {
    const lockCartSql = `SELECT "id", "restaurant_id", "version", "session_allergens", "session_max_total", "session_diet"
       FROM "carts"
       WHERE "user_id" = $1::uuid
       FOR UPDATE`;
    type LockedCartRow = {
      id: string;
      restaurant_id: string | null;
      version: number;
      session_allergens: string[];
      session_max_total: number | null;
      session_diet: string | null;
    };

    let lockedCarts = await tx.$queryRawUnsafe<LockedCartRow[]>(
      lockCartSql,
      userId
    );
    if (lockedCarts.length === 0) {
      await tx.$executeRawUnsafe(
        `INSERT INTO "carts" ("user_id") VALUES ($1::uuid) ON CONFLICT ("user_id") DO NOTHING`,
        userId
      );
      lockedCarts = await tx.$queryRawUnsafe<LockedCartRow[]>(
        lockCartSql,
        userId
      );
    }
    const cart = lockedCarts[0];

    // Removal via quantity: 0 with mode: "set"
    if (input.quantity === 0) {
      if (input.mode !== "set") {
        throw new DomainError(
          "VALIDATION_ERROR",
          "quantity must be at least 1 when mode is 'add'. Use mode: 'set' with quantity: 0 to remove an item."
        );
      }

      const idsToDelete = [input.dish_id];
      if (input.replace_dish_id) idsToDelete.push(input.replace_dish_id);

      await tx.cartItem.deleteMany({
        where: { cartId: cart.id, dishId: { in: idsToDelete } },
      });

      const remainingItems = await tx.cartItem.findMany({
        where: { cartId: cart.id },
        include: { dish: true },
        orderBy: { dishId: "asc" },
      });

      const nextVersion = cart.version + 1;
      await tx.cart.update({
        where: { id: cart.id },
        data:
          remainingItems.length === 0
            ? {
                restaurantId: null,
                sessionAllergens: [],
                sessionMaxTotal: null,
                sessionDiet: null,
                version: nextVersion,
              }
            : {
                version: nextVersion,
              },
      });

      if (remainingItems.length === 0) {
        return buildCartViewData({
          cartId: cart.id,
          version: nextVersion,
          restaurant: null,
          items: [],
          sessionDiet: null,
          sessionAllergens: [],
          sessionMaxTotal: null,
          ctx,
        });
      }

      const rest = cart.restaurant_id
        ? (getCachedRestaurant(cart.restaurant_id) ??
          (await tx.restaurant.findUnique({
            where: { id: cart.restaurant_id },
          })))
        : null;

      return buildCartViewData({
        cartId: cart.id,
        version: nextVersion,
        restaurant: rest,
        items: remainingItems,
        sessionDiet: cart.session_diet,
        sessionAllergens: cart.session_allergens,
        sessionMaxTotal: cart.session_max_total,
        ctx,
      });
    }

    const dish =
      cachedDish ??
      (await tx.dish.findUnique({
        where: { id: input.dish_id },
        include: { restaurant: true },
      }));
    if (!dish) {
      throw new DomainError("NOT_FOUND", `Dish ${input.dish_id} not found.`);
    }

    if (!isRestaurantOpenNow(dish.restaurant)) {
      throw new DomainError(
        "RESTAURANT_CLOSED",
        `${sanitizeName(dish.restaurant.name)} (${dish.restaurant.id}) is closed and cannot accept orders.`
      );
    }

    const nextSessionAllergens = mergeAllergens(
      cart.session_allergens,
      input.exclude_allergens
    );
    const nextSessionMaxTotal = tightenMaxTotal(
      cart.session_max_total,
      input.max_total
    );
    const currentEffectiveDiet = tightenDiet(
      ctx.profile.diet,
      cart.session_diet as DietType | null | undefined
    );
    const nextEffectiveDiet = tightenDiet(
      currentEffectiveDiet,
      input.diet_constraint
    );
    const effectiveAllergens = mergeAllergens(
      ctx.profile.allergens,
      nextSessionAllergens
    );

    const safety = checkDishSafety(dish, nextEffectiveDiet, effectiveAllergens);
    if (!safety.safe) {
      const suggestions = await buildSafeSuggestions(
        tx,
        dish.restaurantId,
        ctx.defaultAddress.city,
        nextEffectiveDiet,
        effectiveAllergens
      );
      const code = safety.unknownAllergens
        ? "UNKNOWN_ALLERGENS"
        : safety.reasons[0]?.toLowerCase().includes("allergen")
          ? "ALLERGEN_VIOLATION"
          : "DIET_VIOLATION";
      throw new DomainError(
        code,
        `Cannot add ${sanitizeName(dish.name)}: ${safety.reasons.join("; ")}`,
        { suggestions }
      );
    }

    const existingItems = await tx.cartItem.findMany({
      where: { cartId: cart.id },
      include: { dish: true },
    });

    const survivingItems = existingItems.filter(
      (i) => i.dishId !== input.replace_dish_id
    );

    const isSwitchingRestaurant =
      Boolean(cart.restaurant_id) &&
      cart.restaurant_id !== dish.restaurantId &&
      survivingItems.length > 0;

    if (isSwitchingRestaurant && !input.replace_restaurant) {
      const currentRest =
        getCachedRestaurant(cart.restaurant_id!) ??
        (await tx.restaurant.findUnique({
          where: { id: cart.restaurant_id! },
        }));
      throw new DomainError(
        "RESTAURANT_CONFLICT",
        `Cart already contains items from ${sanitizeName(currentRest?.name ?? cart.restaurant_id!)}. Clear the cart or set replace_restaurant: true after confirming with the user.`,
        {
          details: {
            current_restaurant_id: cart.restaurant_id,
            current_restaurant_name: sanitizeName(
              currentRest?.name ?? cart.restaurant_id!
            ),
            requested_restaurant_id: dish.restaurantId,
            requested_restaurant_name: sanitizeName(dish.restaurant.name),
          },
        }
      );
    }

    const sameRestaurantSurviving = isSwitchingRestaurant
      ? []
      : survivingItems;
    const currentItem =
      cart.restaurant_id === dish.restaurantId || input.replace_restaurant
        ? sameRestaurantSurviving.find((i) => i.dishId === dish.id)
        : undefined;
    const newQuantity =
      input.mode === "set"
        ? input.quantity
        : (currentItem?.quantity ?? 0) + input.quantity;

    const finalItems: CartViewItemInput[] = [
      ...sameRestaurantSurviving
        .filter((i) => i.dishId !== dish.id)
        .map((i) => ({ quantity: i.quantity, dish: i.dish })),
      { quantity: newQuantity, dish },
    ];

    const resultingTotal = finalItems.reduce(
      (sum, item) => sum + item.dish.price * item.quantity,
      0
    );

    if (
      nextSessionMaxTotal !== null &&
      resultingTotal > nextSessionMaxTotal
    ) {
      throw new DomainError(
        "BUDGET_EXCEEDED",
        `Adding ${sanitizeName(dish.name)} would bring cart total to ₹${resultingTotal}, exceeding the ₹${nextSessionMaxTotal} hard budget limit.`
      );
    }

    if (isSwitchingRestaurant) {
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    } else if (input.replace_dish_id) {
      await tx.cartItem.deleteMany({
        where: { cartId: cart.id, dishId: input.replace_dish_id },
      });
    }

    await tx.cartItem.upsert({
      where: {
        cartId_dishId: { cartId: cart.id, dishId: dish.id },
      },
      update: {
        quantity: newQuantity,
        unitPrice: dish.price,
      },
      create: {
        cartId: cart.id,
        dishId: dish.id,
        quantity: newQuantity,
        unitPrice: dish.price,
      },
    });

    const nextSessionDiet =
      nextEffectiveDiet !== ctx.profile.diet ? nextEffectiveDiet : null;
    const nextVersion = cart.version + 1;

    await tx.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: dish.restaurantId,
        sessionAllergens: nextSessionAllergens,
        sessionMaxTotal: nextSessionMaxTotal,
        sessionDiet: nextSessionDiet,
        version: nextVersion,
      },
    });

    return buildCartViewData({
      cartId: cart.id,
      version: nextVersion,
      restaurant: dish.restaurant,
      items: finalItems,
      sessionDiet: nextSessionDiet,
      sessionAllergens: nextSessionAllergens,
      sessionMaxTotal: nextSessionMaxTotal,
      ctx,
    });
  }, TX_OPTIONS);
}

export async function previewOrder(
  userId: string,
  rawInput: unknown,
  options?: { source?: "mcp" | "genie" }
) {
  const input = PreviewOrderInputSchema.parse(rawInput ?? {});
  const prisma = getPrisma();
  const ctx = await getUserContext(userId);
  const source = options?.source ?? "mcp";

  const preview = await prisma.$transaction(async (tx) => {
    const lockedCarts = await tx.$queryRawUnsafe<
      Array<{
        id: string;
        restaurant_id: string | null;
        version: number;
        session_allergens: string[];
        session_max_total: number | null;
        session_diet: string | null;
      }>
    >(
      `SELECT "id", "restaurant_id", "version", "session_allergens", "session_max_total", "session_diet"
       FROM "carts"
       WHERE "user_id" = $1::uuid
       FOR UPDATE`,
      userId
    );

    const cart = lockedCarts[0];
    if (!cart || !cart.restaurant_id) {
      throw new DomainError("CART_EMPTY", "Your cart is empty.");
    }

    const items = await tx.cartItem.findMany({
      where: { cartId: cart.id },
      include: { dish: true },
      orderBy: { dishId: "asc" },
    });

    if (items.length === 0) {
      throw new DomainError("CART_EMPTY", "Your cart is empty.");
    }

    const restaurant =
      getCachedRestaurant(cart.restaurant_id) ??
      (await tx.restaurant.findUnique({
        where: { id: cart.restaurant_id },
      }));
    if (!restaurant || !isRestaurantOpenNow(restaurant)) {
      throw new DomainError(
        "RESTAURANT_CLOSED",
        `${sanitizeName(restaurant?.name ?? cart.restaurant_id)} is closed and cannot take orders.`
      );
    }

    const effectiveDiet = tightenDiet(
      ctx.profile.diet,
      cart.session_diet as DietType | null | undefined
    );
    const effectiveAllergens = mergeAllergens(
      ctx.profile.allergens,
      cart.session_allergens
    );

    let totalAmount = 0;
    let maxPrep = 0;
    const itemisedBill = items.map((item) => {
      const safety = checkDishSafety(
        item.dish,
        effectiveDiet,
        effectiveAllergens
      );
      if (!safety.safe) {
        const code = safety.unknownAllergens
          ? "UNKNOWN_ALLERGENS"
          : safety.reasons[0]?.toLowerCase().includes("allergen")
            ? "ALLERGEN_VIOLATION"
            : "DIET_VIOLATION";
        throw new DomainError(
          code,
          `Item ${sanitizeName(item.dish.name)} failed safety check: ${safety.reasons.join("; ")}`
        );
      }

      const lineTotal = item.dish.price * item.quantity;
      totalAmount += lineTotal;
      if (item.dish.prepMinutes > maxPrep) maxPrep = item.dish.prepMinutes;

      return {
        dish_id: item.dish.id,
        dish_name: sanitizeName(item.dish.name),
        quantity: item.quantity,
        unit_price: item.dish.price,
        line_total: lineTotal,
        prep_minutes: item.dish.prepMinutes,
      };
    });

    const hardMaxTotal = tightenMaxTotal(
      cart.session_max_total,
      input.max_total
    );
    if (hardMaxTotal !== cart.session_max_total) {
      await tx.cart.update({
        where: { id: cart.id },
        data: { sessionMaxTotal: hardMaxTotal },
      });
    }

    const budgetEval = evaluateBudgetAndApproval({
      totalAmount,
      hardMaxTotal,
      defaultBudget: ctx.profile.defaultBudget,
    });

    if (budgetEval.hardExceeded && budgetEval.hardReason) {
      throw new DomainError("BUDGET_EXCEEDED", budgetEval.hardReason);
    }

    const etaMinutes = calculateEtaMinutes(
      maxPrep,
      restaurant.lat,
      restaurant.lng,
      ctx.defaultAddress.lat,
      ctx.defaultAddress.lng
    );

    const ttlSeconds = getConfirmationTtlSeconds();
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    const confirmation = await tx.confirmation.create({
      data: {
        userId,
        cartId: cart.id,
        cartVersion: cart.version,
        restaurantId: restaurant.id,
        itemsSnapshot: itemisedBill,
        totalAmount,
        etaMinutes,
        needsExtraApproval: budgetEval.needsExtraApproval,
        reasons: budgetEval.approvalReasons,
        source,
        userApprovedAfterPreview: false,
        expiresAt,
      },
    });

    return {
      confirmation_id: confirmation.id,
      restaurant: {
        id: restaurant.id,
        name: sanitizeName(restaurant.name),
        city: restaurant.city,
        cuisine: restaurant.cuisine,
      },
      itemised_bill: itemisedBill,
      total: totalAmount,
      eta_minutes: etaMinutes,
      expires_at: confirmation.expiresAt.toISOString(),
      expires_in_seconds: ttlSeconds,
      needs_extra_approval: confirmation.needsExtraApproval,
      reasons: confirmation.reasons,
    };
  }, TX_OPTIONS);

  return preview;
}

export async function getActivePendingConfirmation(userId: string) {
  const prisma = getPrisma();
  const cart = await prisma.cart.findUnique({
    where: { userId },
    select: { id: true, version: true },
  });
  if (!cart) return null;

  const conf = await prisma.confirmation.findFirst({
    where: {
      userId,
      cartId: cart.id,
      cartVersion: cart.version,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!conf) return null;

  return {
    confirmation_id: conf.id,
    restaurant_id: conf.restaurantId,
    total: conf.totalAmount,
    eta_minutes: conf.etaMinutes,
    needs_extra_approval: conf.needsExtraApproval,
    reasons: conf.reasons,
    user_approved_after_preview: conf.userApprovedAfterPreview,
    expires_at: conf.expiresAt.toISOString(),
  };
}

export async function markGeniePreviewApproved(
  userId: string,
  confirmationId?: string
): Promise<number> {
  const prisma = getPrisma();
  const now = new Date();
  const res = await prisma.confirmation.updateMany({
    where: {
      userId,
      source: "genie",
      usedAt: null,
      expiresAt: { gt: now },
      ...(confirmationId ? { id: confirmationId } : {}),
    },
    data: {
      userApprovedAfterPreview: true,
    },
  });
  return res.count;
}

export async function placeOrder(
  userId: string,
  rawInput: unknown,
  options?: { calledFromGenie?: boolean; paymentNote?: string }
) {
  const input = PlaceOrderInputSchema.parse(rawInput);
  const prisma = getPrisma();
  const ctx = await getUserContext(userId);
  const stepDelayMs = getOrderStepDelayMs();

  const placed = await prisma.$transaction(async (tx) => {
    const lockedConfs = await tx.$queryRawUnsafe<
      Array<{
        id: string;
        user_id: string;
        cart_id: string;
        cart_version: number;
        restaurant_id: string;
        total_amount: number;
        eta_minutes: number;
        needs_extra_approval: boolean;
        reasons: string[];
        source: string;
        user_approved_after_preview: boolean;
        expires_at: Date;
        used_at: Date | null;
      }>
    >(
      `SELECT "id", "user_id", "cart_id", "cart_version", "restaurant_id",
              "total_amount", "eta_minutes", "needs_extra_approval", "reasons",
              "source", "user_approved_after_preview", "expires_at", "used_at"
       FROM "confirmations"
       WHERE "id" = $1::uuid AND "user_id" = $2::uuid
       FOR UPDATE`,
      input.confirmation_id,
      userId
    );

    if (lockedConfs.length === 0) {
      throw new DomainError(
        "NOT_FOUND",
        `Confirmation ${input.confirmation_id} not found.`
      );
    }

    const conf = lockedConfs[0];
    const now = new Date();

    if (conf.used_at !== null) {
      throw new DomainError(
        "CONFIRMATION_USED",
        "This confirmation ID has already been used."
      );
    }

    if (conf.expires_at.getTime() <= now.getTime()) {
      throw new DomainError(
        "CONFIRMATION_EXPIRED",
        "This confirmation has expired. Please preview the order again."
      );
    }

    if (
      conf.source === "genie" &&
      options?.calledFromGenie &&
      !conf.user_approved_after_preview
    ) {
      throw new DomainError(
        "HUMAN_APPROVAL_REQUIRED",
        "Waiting for a user reply or confirmation click before placing this order."
      );
    }

    const lockedCarts = await tx.$queryRawUnsafe<
      Array<{
        id: string;
        restaurant_id: string | null;
        version: number;
        session_allergens: string[];
        session_max_total: number | null;
        session_diet: string | null;
      }>
    >(
      `SELECT "id", "restaurant_id", "version", "session_allergens", "session_max_total", "session_diet"
       FROM "carts"
       WHERE "id" = $1::uuid AND "user_id" = $2::uuid
       FOR UPDATE`,
      conf.cart_id,
      userId
    );

    const cart = lockedCarts[0];
    if (
      !cart ||
      cart.version !== conf.cart_version ||
      cart.restaurant_id !== conf.restaurant_id
    ) {
      throw new DomainError(
        "CART_CHANGED",
        "Your cart changed after preview. Please preview the order again."
      );
    }

    const cartItems = await tx.cartItem.findMany({
      where: { cartId: cart.id },
      include: { dish: true },
      orderBy: { dishId: "asc" },
    });

    if (cartItems.length === 0) {
      throw new DomainError(
        "CART_CHANGED",
        "Your cart is empty. Please add items and preview again."
      );
    }

    const restaurant =
      getCachedRestaurant(conf.restaurant_id) ??
      (await tx.restaurant.findUnique({
        where: { id: conf.restaurant_id },
      }));
    if (!restaurant || !isRestaurantOpenNow(restaurant)) {
      throw new DomainError(
        "RESTAURANT_CLOSED",
        `${sanitizeName(restaurant?.name ?? conf.restaurant_id)} is closed and cannot accept orders.`
      );
    }

    const effectiveDiet = tightenDiet(
      ctx.profile.diet,
      cart.session_diet as DietType | null | undefined
    );
    const effectiveAllergens = mergeAllergens(
      ctx.profile.allergens,
      cart.session_allergens
    );

    let recomputedTotal = 0;
    let maxPrep = 0;
    for (const item of cartItems) {
      const safety = checkDishSafety(
        item.dish,
        effectiveDiet,
        effectiveAllergens
      );
      if (!safety.safe) {
        const code = safety.unknownAllergens
          ? "UNKNOWN_ALLERGENS"
          : safety.reasons[0]?.toLowerCase().includes("allergen")
            ? "ALLERGEN_VIOLATION"
            : "DIET_VIOLATION";
        throw new DomainError(
          code,
          `Order blocked on re-check for ${sanitizeName(item.dish.name)}: ${safety.reasons.join("; ")}`
        );
      }
      recomputedTotal += item.dish.price * item.quantity;
      if (item.dish.prepMinutes > maxPrep) maxPrep = item.dish.prepMinutes;
    }

    if (
      cart.session_max_total !== null &&
      recomputedTotal > cart.session_max_total
    ) {
      throw new DomainError(
        "BUDGET_EXCEEDED",
        `Order total ₹${recomputedTotal} exceeds hard budget cap of ₹${cart.session_max_total}.`
      );
    }

    if (conf.needs_extra_approval && input.extra_approval !== true) {
      throw new DomainError(
        "EXTRA_APPROVAL_REQUIRED",
        `Extra approval is required before placing this order: ${conf.reasons.join("; ")}`,
        {
          details: {
            reasons: conf.reasons,
            total: recomputedTotal,
          },
        }
      );
    }

    await tx.confirmation.update({
      where: { id: conf.id },
      data: { usedAt: now },
    });

    const etaMinutes = calculateEtaMinutes(
      maxPrep,
      restaurant.lat,
      restaurant.lng,
      ctx.defaultAddress.lat,
      ctx.defaultAddress.lng
    );

    const orderNumber = `TWG-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;

    const order = await tx.order.create({
      data: {
        orderNumber,
        userId,
        restaurantId: restaurant.id,
        confirmationId: conf.id,
        addressSnapshot: {
          label: ctx.defaultAddress.label,
          city: ctx.defaultAddress.city,
          addressLine: ctx.defaultAddress.addressLine,
          lat: ctx.defaultAddress.lat,
          lng: ctx.defaultAddress.lng,
        },
        status: "PLACED",
        totalAmount: recomputedTotal,
        etaMinutes,
        nextTransitionAt: new Date(now.getTime() + stepDelayMs),
        items: {
          create: cartItems.map((i) => ({
            dishId: i.dish.id,
            dishName: sanitizeName(i.dish.name),
            quantity: i.quantity,
            unitPrice: i.dish.price,
            lineTotal: i.dish.price * i.quantity,
          })),
        },
        events: {
          create: {
            status: "PLACED",
            note:
              options?.paymentNote || "Order placed and sent to restaurant.",
            createdAt: now,
          },
        },
      },
      include: {
        items: true,
        events: { orderBy: { createdAt: "asc" } },
        restaurant: true,
      },
    });

    // Clear cart after successful order placement
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: null,
        sessionAllergens: [],
        sessionMaxTotal: null,
        sessionDiet: null,
        version: { increment: 1 },
      },
    });

    return order;
  }, TX_OPTIONS);

  orderEventsBus.emitOrderUpdate({
    orderId: placed.id,
    orderNumber: placed.orderNumber,
    userId,
    status: "PLACED",
    note: "Order placed and sent to restaurant.",
    updatedAt: placed.createdAt.toISOString(),
  });

  return formatOrder(placed);
}

function formatOrder(order: {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: number;
  etaMinutes: number;
  createdAt: Date;
  updatedAt: Date;
  cancelledAt: Date | null;
  deliveredAt: Date | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  items: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  events: Array<{
    status: string;
    note: string;
    createdAt: Date;
  }>;
}) {
  return {
    order_id: order.id,
    order_number: order.orderNumber,
    status: order.status as OrderStatus,
    restaurant: {
      id: order.restaurant.id,
      name: sanitizeName(order.restaurant.name),
      city: order.restaurant.city,
      cuisine: order.restaurant.cuisine,
    },
    items: order.items.map((i) => ({
      dish_id: i.dishId,
      dish_name: sanitizeName(i.dishName),
      quantity: i.quantity,
      unit_price: i.unitPrice,
      line_total: i.lineTotal,
    })),
    total: order.totalAmount,
    eta_minutes: order.etaMinutes,
    history: order.events.map((e) => ({
      status: e.status as OrderStatus,
      note: e.note,
      timestamp: e.createdAt.toISOString(),
    })),
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
    cancelled_at: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    delivered_at: order.deliveredAt ? order.deliveredAt.toISOString() : null,
  };
}

export async function trackOrder(userId: string, orderId: string) {
  const prisma = getPrisma();
  const parsedId = z.string().uuid().safeParse(orderId);
  if (!parsedId.success) {
    throw new DomainError("NOT_FOUND", `Order ${orderId} not found.`);
  }

  const order = await prisma.order.findFirst({
    where: { id: parsedId.data, userId },
    include: {
      restaurant: true,
      items: true,
      events: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!order) {
    throw new DomainError("NOT_FOUND", `Order ${orderId} not found.`);
  }

  return formatOrder(order);
}

export async function listOrders(userId: string) {
  const prisma = getPrisma();
  const orders = await prisma.order.findMany({
    where: { userId },
    include: {
      restaurant: true,
      items: true,
      events: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  return orders.map(formatOrder);
}

export async function cancelOrder(userId: string, orderId: string) {
  const prisma = getPrisma();
  const parsedId = z.string().uuid().safeParse(orderId);
  if (!parsedId.success) {
    throw new DomainError("NOT_FOUND", `Order ${orderId} not found.`);
  }

  const cancelled = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRawUnsafe<
      Array<{
        id: string;
        order_number: string;
        status: string;
      }>
    >(
      `SELECT "id", "order_number", "status"
       FROM "orders"
       WHERE "id" = $1::uuid AND "user_id" = $2::uuid
       FOR UPDATE`,
      parsedId.data,
      userId
    );

    if (locked.length === 0) {
      throw new DomainError("NOT_FOUND", `Order ${orderId} not found.`);
    }

    const row = locked[0];
    if (row.status !== "PLACED" && row.status !== "ACCEPTED") {
      throw new DomainError(
        "CANCEL_NOT_ALLOWED",
        `Order ${row.order_number} cannot be cancelled in status ${row.status}. Cancellation is only allowed in PLACED or ACCEPTED.`
      );
    }

    const now = new Date();
    await tx.order.update({
      where: { id: row.id },
      data: {
        status: "CANCELLED",
        nextTransitionAt: null,
        cancelledAt: now,
      },
    });

    await tx.orderEvent.create({
      data: {
        orderId: row.id,
        status: "CANCELLED",
        note: "Order cancelled by user.",
        createdAt: now,
      },
    });

    const full = await tx.order.findUniqueOrThrow({
      where: { id: row.id },
      include: {
        restaurant: true,
        items: true,
        events: { orderBy: { createdAt: "asc" } },
      },
    });

    return full;
  }, TX_OPTIONS);

  orderEventsBus.emitOrderUpdate({
    orderId: cancelled.id,
    orderNumber: cancelled.orderNumber,
    userId,
    status: "CANCELLED",
    note: "Order cancelled by user.",
    updatedAt: cancelled.updatedAt.toISOString(),
  });

  return {
    cancelled: true,
    order: formatOrder(cancelled),
  };
}

export async function getUsualOrders(userId: string) {
  const prisma = getPrisma();
  const ctx = await getUserContext(userId);
  const pastOrders = await prisma.order.findMany({
    where: { userId, status: { not: "CANCELLED" } },
    include: {
      restaurant: true,
      items: { include: { dish: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 15,
  });

  const freq = new Map<
    string,
    {
      dish_id: string;
      dish_name: string;
      restaurant_id: string;
      restaurant_name: string;
      price: number;
      order_count: number;
    }
  >();

  for (const ord of pastOrders) {
    for (const item of ord.items) {
      if (!isRestaurantOpenNow(ord.restaurant)) continue;
      const safety = checkDishSafety(
        item.dish,
        ctx.profile.diet,
        ctx.profile.allergens
      );
      if (!safety.safe) continue;
      const existing = freq.get(item.dishId);
      if (existing) {
        existing.order_count += item.quantity;
      } else {
        freq.set(item.dishId, {
          dish_id: item.dishId,
          dish_name: sanitizeName(item.dish.name),
          restaurant_id: ord.restaurant.id,
          restaurant_name: sanitizeName(ord.restaurant.name),
          price: item.dish.price,
          order_count: item.quantity,
        });
      }
    }
  }

  return [...freq.values()]
    .sort((a, b) => b.order_count - a.order_count)
    .slice(0, 5);
}

export async function getTimeOfDaySuggestions(userId: string) {
  const ctx = await getUserContext(userId);
  const hourIst = new Date(Date.now() + 330 * 60 * 1000).getUTCHours();

  let period: "breakfast" | "lunch" | "snack" | "dinner" = "dinner";
  let keywords: RegExp = /biryani|paneer|curry|rice|dosa/i;
  if (hourIst >= 6 && hourIst < 11) {
    period = "breakfast";
    keywords = /dosa|idli|upma|poha|paratha|uttapam|tea|coffee/i;
  } else if (hourIst >= 11 && hourIst < 16) {
    period = "lunch";
    keywords = /biryani|thali|rice|salad|bowl|dal|curry/i;
  } else if (hourIst >= 16 && hourIst < 19) {
    period = "snack";
    keywords = /chaat|samosa|vada|pakora|momos|dessert|gulab|brownie|coffee/i;
  }

  const cityRests = await getRestaurantsByCity(ctx.defaultAddress.city);
  const suggestions = [];
  for (const r of cityRests) {
    if (!isRestaurantOpenNow(r)) continue;
    const travel = calculateTravelMinutes(
      r.lat,
      r.lng,
      ctx.defaultAddress.lat,
      ctx.defaultAddress.lng
    );
    for (const d of r.dishes) {
      if (!keywords.test(d.name)) continue;
      if (!checkDishSafety(d, ctx.profile.diet, ctx.profile.allergens).safe) {
        continue;
      }
      suggestions.push({
        dish_id: d.id,
        name: sanitizeName(d.name),
        restaurant_id: r.id,
        restaurant_name: sanitizeName(r.name),
        price: d.price,
        eta_minutes: d.prepMinutes + travel,
        rating: d.rating,
      });
    }
  }

  suggestions.sort((a, b) => b.rating - a.rating);
  return {
    period,
    city: ctx.defaultAddress.city,
    suggestions: suggestions.slice(0, 6),
  };
}

const MultiCartItemInputSchema = z.object({
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(["add", "set"]).default("add"),
});

const MultiPlaceOrdersSchema = z.object({
  extra_approval: z.boolean().optional(),
  payment_method: z.string().trim().max(60).optional(),
  payment_ref: z.string().trim().max(60).optional(),
});

export async function viewMultiCart(userId: string) {
  const prisma = getPrisma();
  const [ctx, primaryCart, extraItems] = await Promise.all([
    getUserContext(userId),
    viewCart(userId),
    prisma.multiCartItem.findMany({
      where: { userId },
      include: { restaurant: true, dish: true },
      orderBy: [{ restaurantId: "asc" }, { dishId: "asc" }],
    }),
  ]);

  const bucketMap = new Map<
    string,
    {
      restaurant: {
        id: string;
        name: string;
        city: string;
        cuisine: string;
        open_now: boolean;
      };
      items: Array<{
        dish_id: string;
        name: string;
        veg_type: "veg" | "egg" | "nonveg";
        jain_friendly: boolean;
        spice_level: number;
        allergens: string[];
        quantity: number;
        unit_price: number;
        line_total: number;
        prep_minutes: number;
        source: "primary" | "multi";
      }>;
      subtotal: number;
      max_prep: number;
      lat: number;
      lng: number;
      eta_minutes: number;
    }
  >();

  if (primaryCart.restaurant && primaryCart.items.length > 0) {
    const restRow = getCachedRestaurant(primaryCart.restaurant.id);
    bucketMap.set(primaryCart.restaurant.id, {
      restaurant: {
        id: primaryCart.restaurant.id,
        name: primaryCart.restaurant.name,
        city: primaryCart.restaurant.city,
        cuisine: primaryCart.restaurant.cuisine,
        open_now: primaryCart.restaurant.open_now,
      },
      items: primaryCart.items.map((i) => ({
        ...i,
        source: "primary" as const,
      })),
      subtotal: primaryCart.total,
      max_prep: Math.max(...primaryCart.items.map((i) => i.prep_minutes)),
      lat: restRow?.lat ?? ctx.defaultAddress.lat,
      lng: restRow?.lng ?? ctx.defaultAddress.lng,
      eta_minutes: primaryCart.eta_minutes ?? 25,
    });
  }

  for (const row of extraItems) {
    const r = row.restaurant;
    let bucket = bucketMap.get(r.id);
    if (!bucket) {
      bucket = {
        restaurant: {
          id: r.id,
          name: sanitizeName(r.name),
          city: r.city,
          cuisine: r.cuisine,
          open_now: isRestaurantOpenNow(r),
        },
        items: [],
        subtotal: 0,
        max_prep: 0,
        lat: r.lat,
        lng: r.lng,
        eta_minutes: 0,
      };
      bucketMap.set(r.id, bucket);
    }
    const existingItem = bucket.items.find((i) => i.dish_id === row.dishId);
    const lineTotal = row.dish.price * row.quantity;
    if (existingItem) {
      existingItem.quantity += row.quantity;
      existingItem.line_total += lineTotal;
    } else {
      bucket.items.push({
        dish_id: row.dishId,
        name: sanitizeName(row.dish.name),
        veg_type: row.dish.vegType as "veg" | "egg" | "nonveg",
        jain_friendly: row.dish.jainFriendly,
        spice_level: row.dish.spiceLevel,
        allergens: row.dish.allergens,
        quantity: row.quantity,
        unit_price: row.dish.price,
        line_total: lineTotal,
        prep_minutes: row.dish.prepMinutes,
        source: "multi",
      });
    }
    bucket.subtotal += lineTotal;
    if (row.dish.prepMinutes > bucket.max_prep) {
      bucket.max_prep = row.dish.prepMinutes;
    }
  }

  const buckets = [...bucketMap.values()].map((b) => ({
    restaurant: b.restaurant,
    items: b.items,
    subtotal: b.subtotal,
    eta_minutes: calculateEtaMinutes(
      b.max_prep,
      b.lat,
      b.lng,
      ctx.defaultAddress.lat,
      ctx.defaultAddress.lng
    ),
  }));

  const grandTotal = buckets.reduce((s, b) => s + b.subtotal, 0);
  const totalItems = buckets.reduce(
    (s, b) => s + b.items.reduce((isum, i) => isum + i.quantity, 0),
    0
  );
  const budgetEval = evaluateBudgetAndApproval({
    totalAmount: grandTotal,
    defaultBudget: ctx.profile.defaultBudget,
  });

  return {
    primary_cart: primaryCart,
    buckets,
    restaurant_count: buckets.length,
    total_items: totalItems,
    grand_total: grandTotal,
    needs_extra_approval: budgetEval.needsExtraApproval,
    approval_reasons: budgetEval.approvalReasons,
  };
}

export async function addMultiCartItem(userId: string, rawInput: unknown) {
  const input = MultiCartItemInputSchema.parse(rawInput);
  const prisma = getPrisma();
  const [ctx, primaryCart] = await Promise.all([
    getUserContext(userId),
    prisma.cart.findUnique({
      where: { userId },
      include: { items: true },
    }),
  ]);

  // If primary cart already owns this restaurant or is empty, keep in primary cart
  const existingExtra = await prisma.multiCartItem.findUnique({
    where: { userId_dishId: { userId, dishId: input.dish_id } },
  });

  if (input.quantity === 0) {
    if (input.mode !== "set") {
      throw new DomainError(
        "VALIDATION_ERROR",
        "Use mode: 'set' with quantity: 0 to remove an item."
      );
    }
    if (existingExtra) {
      await prisma.multiCartItem.delete({ where: { id: existingExtra.id } });
    }
    const inPrimary = primaryCart?.items.some((i) => i.dishId === input.dish_id);
    if (inPrimary) {
      await addToCart(userId, {
        dish_id: input.dish_id,
        quantity: 0,
        mode: "set",
      });
    }
    return viewMultiCart(userId);
  }

  const dish =
    getCachedDishWithRestaurant(input.dish_id) ??
    (await prisma.dish.findUnique({
      where: { id: input.dish_id },
      include: { restaurant: true },
    }));
  if (!dish) {
    throw new DomainError("NOT_FOUND", `Dish ${input.dish_id} not found.`);
  }
  if (!isRestaurantOpenNow(dish.restaurant)) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `${sanitizeName(dish.restaurant.name)} is closed and cannot accept orders.`
    );
  }

  const effectiveDiet = tightenDiet(
    ctx.profile.diet,
    primaryCart?.sessionDiet as DietType | null | undefined
  );
  const effectiveAllergens = mergeAllergens(
    ctx.profile.allergens,
    primaryCart?.sessionAllergens
  );
  const safety = checkDishSafety(dish, effectiveDiet, effectiveAllergens);
  if (!safety.safe) {
    const code = safety.unknownAllergens
      ? "UNKNOWN_ALLERGENS"
      : safety.reasons[0]?.toLowerCase().includes("allergen")
        ? "ALLERGEN_VIOLATION"
        : "DIET_VIOLATION";
    throw new DomainError(
      code,
      `Cannot add ${sanitizeName(dish.name)}: ${safety.reasons.join("; ")}`
    );
  }

  const primaryEmptyOrSame =
    !primaryCart ||
    !primaryCart.restaurantId ||
    primaryCart.items.length === 0 ||
    primaryCart.restaurantId === dish.restaurantId;

  if (primaryEmptyOrSame && !existingExtra) {
    await addToCart(userId, {
      dish_id: input.dish_id,
      quantity: input.quantity,
      mode: input.mode,
    });
    return viewMultiCart(userId);
  }

  const nextQty =
    input.mode === "set"
      ? input.quantity
      : (existingExtra?.quantity ?? 0) + input.quantity;

  await prisma.multiCartItem.upsert({
    where: { userId_dishId: { userId, dishId: dish.id } },
    update: { quantity: nextQty, unitPrice: dish.price },
    create: {
      userId,
      restaurantId: dish.restaurantId,
      dishId: dish.id,
      quantity: nextQty,
      unitPrice: dish.price,
    },
  });

  return viewMultiCart(userId);
}

export async function clearMultiCart(userId: string) {
  const prisma = getPrisma();
  await prisma.multiCartItem.deleteMany({ where: { userId } });
  await clearCart(userId);
  return viewMultiCart(userId);
}

export async function placeMultiRestaurantOrders(
  userId: string,
  rawInput: unknown
) {
  const input = MultiPlaceOrdersSchema.parse(rawInput ?? {});
  const prisma = getPrisma();
  const ctx = await getUserContext(userId);
  const stepDelayMs = getOrderStepDelayMs();

  const placedOrders = await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({
      where: { userId },
      include: {
        restaurant: true,
        items: { include: { dish: true } },
      },
    });
    const extraItems = await tx.multiCartItem.findMany({
      where: { userId },
      include: { restaurant: true, dish: true },
      orderBy: [{ restaurantId: "asc" }, { dishId: "asc" }],
    });

    type LineSpec = {
      restaurant: {
        id: string;
        name: string;
        city: string;
        cuisine: string;
        lat: number;
        lng: number;
        openHours: string;
        isOpen: boolean;
      };
      items: Array<{
        dishId: string;
        dish: typeof extraItems[number]["dish"];
        quantity: number;
      }>;
    };

    const byRest = new Map<string, LineSpec>();
    if (cart?.restaurant && cart.items.length > 0) {
      byRest.set(cart.restaurant.id, {
        restaurant: cart.restaurant,
        items: cart.items.map((i) => ({
          dishId: i.dishId,
          dish: i.dish,
          quantity: i.quantity,
        })),
      });
    }
    for (const row of extraItems) {
      let group = byRest.get(row.restaurantId);
      if (!group) {
        group = { restaurant: row.restaurant, items: [] };
        byRest.set(row.restaurantId, group);
      }
      const existing = group.items.find((i) => i.dishId === row.dishId);
      if (existing) {
        existing.quantity += row.quantity;
      } else {
        group.items.push({
          dishId: row.dishId,
          dish: row.dish,
          quantity: row.quantity,
        });
      }
    }

    if (byRest.size === 0) {
      throw new DomainError("CART_EMPTY", "Your cart is empty.");
    }

    const effectiveDiet = tightenDiet(
      ctx.profile.diet,
      cart?.sessionDiet as DietType | null | undefined
    );
    const effectiveAllergens = mergeAllergens(
      ctx.profile.allergens,
      cart?.sessionAllergens
    );

    let grandTotal = 0;
    for (const spec of byRest.values()) {
      if (!isRestaurantOpenNow(spec.restaurant)) {
        throw new DomainError(
          "RESTAURANT_CLOSED",
          `${sanitizeName(spec.restaurant.name)} is closed.`
        );
      }
      for (const item of spec.items) {
        const safety = checkDishSafety(
          item.dish,
          effectiveDiet,
          effectiveAllergens
        );
        if (!safety.safe) {
          throw new DomainError(
            "ALLERGEN_VIOLATION",
            `Item ${sanitizeName(item.dish.name)} violates safety rules: ${safety.reasons.join("; ")}`
          );
        }
        grandTotal += item.dish.price * item.quantity;
      }
    }

    const budgetEval = evaluateBudgetAndApproval({
      totalAmount: grandTotal,
      defaultBudget: ctx.profile.defaultBudget,
    });
    if (budgetEval.needsExtraApproval && !input.extra_approval) {
      throw new DomainError(
        "EXTRA_APPROVAL_REQUIRED",
        `Extra approval required: ${budgetEval.approvalReasons.join("; ")}`
      );
    }

    const ensuredCart =
      cart ?? (await tx.cart.create({ data: { userId } }));

    const now = new Date();
    const createdOrders = [];
    let index = 0;
    for (const spec of byRest.values()) {
      index += 1;
      const subtotal = spec.items.reduce(
        (s, i) => s + i.dish.price * i.quantity,
        0
      );
      const maxPrep = Math.max(...spec.items.map((i) => i.dish.prepMinutes));
      const etaMinutes = calculateEtaMinutes(
        maxPrep,
        spec.restaurant.lat,
        spec.restaurant.lng,
        ctx.defaultAddress.lat,
        ctx.defaultAddress.lng
      );

      const conf = await tx.confirmation.create({
        data: {
          userId,
          cartId: ensuredCart.id,
          cartVersion: ensuredCart.version,
          restaurantId: spec.restaurant.id,
          itemsSnapshot: spec.items.map((i) => ({
            dish_id: i.dishId,
            dish_name: sanitizeName(i.dish.name),
            quantity: i.quantity,
            unit_price: i.dish.price,
            line_total: i.dish.price * i.quantity,
          })),
          totalAmount: subtotal,
          etaMinutes,
          needsExtraApproval: budgetEval.needsExtraApproval,
          reasons: budgetEval.approvalReasons,
          source: "mcp",
          userApprovedAfterPreview: true,
          expiresAt: new Date(Date.now() + 60000),
          usedAt: now,
        },
      });

      const orderNumber = `TWG-M${index}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const note = input.payment_method
        ? `Multi-restaurant order placed via ${input.payment_method}${input.payment_ref ? ` (${input.payment_ref})` : ""}.`
        : "Multi-restaurant order placed and sent to restaurant.";

      const order = await tx.order.create({
        data: {
          orderNumber,
          userId,
          restaurantId: spec.restaurant.id,
          confirmationId: conf.id,
          addressSnapshot: {
            label: ctx.defaultAddress.label,
            city: ctx.defaultAddress.city,
            addressLine: ctx.defaultAddress.addressLine,
            lat: ctx.defaultAddress.lat,
            lng: ctx.defaultAddress.lng,
          },
          status: "PLACED",
          totalAmount: subtotal,
          etaMinutes,
          nextTransitionAt: new Date(now.getTime() + stepDelayMs),
          items: {
            create: spec.items.map((i) => ({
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
              note,
              createdAt: now,
            },
          },
        },
        include: {
          restaurant: true,
          items: true,
          events: { orderBy: { createdAt: "asc" } },
        },
      });
      createdOrders.push(order);
    }

    await tx.multiCartItem.deleteMany({ where: { userId } });
    if (cart) {
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: null,
          sessionAllergens: [],
          sessionMaxTotal: null,
          sessionDiet: null,
          version: { increment: 1 },
        },
      });
    }

    return createdOrders;
  }, TX_OPTIONS);

  for (const placed of placedOrders) {
    orderEventsBus.emitOrderUpdate({
      orderId: placed.id,
      orderNumber: placed.orderNumber,
      userId,
      status: "PLACED",
      note: "Multi-restaurant order placed.",
      updatedAt: placed.createdAt.toISOString(),
    });
  }

  return {
    orders: placedOrders.map(formatOrder),
    grand_total: placedOrders.reduce((s, o) => s + o.totalAmount, 0),
  };
}
