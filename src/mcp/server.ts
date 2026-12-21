import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z, ZodError } from "zod";
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "../domain/commerce.js";
import { DomainError } from "../domain/errors.js";

const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

const DishSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int(),
  allergens: z.array(z.string()),
  price: z.number().int(),
  prep_minutes: z.number().int(),
  eta_minutes: z.number().int(),
  rating: z.number(),
  tags: z.array(z.string()),
});

const CartOutputSchema = z.object({
  cart_id: z.string().nullable(),
  version: z.number().int(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      is_open: z.boolean(),
      open_now: z.boolean(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.enum(["veg", "egg", "nonveg"]),
      jain_friendly: z.boolean(),
      spice_level: z.number().int(),
      allergens: z.array(z.string()),
      quantity: z.number().int(),
      unit_price: z.number().int(),
      line_total: z.number().int(),
      prep_minutes: z.number().int(),
    })
  ),
  total: z.number().int(),
  eta_minutes: z.number().int().nullable(),
  session_constraints: z.object({
    diet: z.string().nullable(),
    allergens: z.array(z.string()),
    max_total: z.number().int().nullable(),
  }),
  warnings: z.array(z.string()),
});

const OrderOutputSchema = z.object({
  order_id: z.string(),
  order_number: z.string(),
  status: OrderStatusSchema,
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
  }),
  items: z.array(
    z.object({
      dish_id: z.string(),
      dish_name: z.string(),
      quantity: z.number().int(),
      unit_price: z.number().int(),
      line_total: z.number().int(),
    })
  ),
  total: z.number().int(),
  eta_minutes: z.number().int(),
  history: z.array(
    z.object({
      status: OrderStatusSchema,
      note: z.string(),
      timestamp: z.string(),
    })
  ),
  created_at: z.string(),
  updated_at: z.string(),
  cancelled_at: z.string().nullable(),
  delivered_at: z.string().nullable(),
});

function toToolSuccess<T extends Record<string, unknown>>(data: T) {
  return {
    structuredContent: data,
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  };
}

function toToolError(err: unknown) {
  if (err instanceof DomainError) {
    const payload = {
      code: err.code,
      message: err.message,
      suggestions: err.suggestions ?? [],
    };
    return {
      isError: true as const,
      content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    };
  }
  if (err instanceof ZodError) {
    const payload = {
      code: "VALIDATION_ERROR",
      message: err.issues
        .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
        .join("; "),
      suggestions: [] as string[],
    };
    return {
      isError: true as const,
      content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    };
  }
  const payload = {
    code: "INTERNAL_ERROR",
    message: err instanceof Error ? err.message : "Internal server error",
    suggestions: [] as string[],
  };
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
  };
}

export function createTwiggyMcpServer(options: {
  userId: string;
  isGenie?: boolean;
}): McpServer {
  const { userId, isGenie = false } = options;

  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants",
      description:
        "Search restaurants and matching safe dishes in the authenticated user's delivery city. Automatically enforces the user's diet and allergen restrictions and computes Haversine delivery ETAs. Returns structured fields only (no untrusted descriptions).",
      inputSchema: {
        query: z.string().max(120).optional(),
        cuisine: z.string().max(60).optional(),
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
      },
      outputSchema: {
        city: z.string(),
        total: z.number().int(),
        limit: z.number().int(),
        offset: z.number().int(),
        has_more: z.boolean(),
        restaurants: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            rating: z.number(),
            price_band: z.number().int(),
            open_hours: z.string(),
            is_open: z.boolean(),
            open_now: z.boolean(),
            distance_km: z.number(),
            travel_minutes: z.number().int(),
            eta_minutes: z.number().int(),
            matching_dishes_count: z.number().int(),
            matching_dishes: z.array(DishSummarySchema),
          })
        ),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const result = await searchRestaurants(userId, args);
        return toToolSuccess(result);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    "get_menu",
    {
      title: "Get Restaurant Menu",
      description:
        "Retrieve paginated dishes for a restaurant with allergens, ETA, derived tags, and blocked_reason for any dish violating the user's diet or allergen profile.",
      inputSchema: {
        restaurant_id: z.string().min(1),
        safe_only: z.boolean().optional(),
        max_price: z.number().int().positive().optional(),
        query: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        offset: z.number().int().min(0).optional(),
      },
      outputSchema: {
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          rating: z.number(),
          price_band: z.number().int(),
          open_hours: z.string(),
          is_open: z.boolean(),
          open_now: z.boolean(),
          travel_minutes: z.number().int(),
        }),
        effective_diet: z.string(),
        blocked_allergens: z.array(z.string()),
        total: z.number().int(),
        limit: z.number().int(),
        offset: z.number().int(),
        has_more: z.boolean(),
        dishes: z.array(
          DishSummarySchema.extend({
            allergens_known: z.boolean(),
            safe: z.boolean(),
            blocked_reason: z.string().nullable(),
          })
        ),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const result = await getMenu(userId, args);
        return toToolSuccess(result);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      title: "Add or Update Cart Item",
      description:
        "Add, update, swap, or remove (quantity: 0 with mode: 'set') a dish in the authenticated user's cart. Enforces open restaurant status, diet, allergens (including session constraints), one-restaurant-per-cart, and hard max_total limits.",
      inputSchema: {
        dish_id: z.string().min(1),
        quantity: z.number().int().min(0).max(50).default(1),
        mode: z.enum(["add", "set"]).default("add"),
        replace_dish_id: z.string().min(1).optional(),
        max_total: z.number().int().positive().optional(),
        exclude_allergens: z.array(z.string()).optional(),
        replace_restaurant: z.boolean().optional(),
      },
      outputSchema: CartOutputSchema,
    },
    async (args) => {
      try {
        const result = await addToCart(userId, args);
        return toToolSuccess(result);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description:
        "View the authenticated user's current cart items, total bill, computed ETA, active session constraints, and warnings.",
      outputSchema: CartOutputSchema,
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const result = await viewCart(userId);
        return toToolSuccess(result);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Validate the cart and generate a single-use, expiring confirmation_id with an itemised bill, ETA, and whether extra_approval is needed (for totals over ₹2,000 or exceeding default profile budget). Always show this preview and obtain user confirmation before calling place_order.",
      inputSchema: {
        max_total: z.number().int().positive().optional(),
      },
      outputSchema: {
        confirmation_id: z.string(),
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
        }),
        itemised_bill: z.array(
          z.object({
            dish_id: z.string(),
            dish_name: z.string(),
            quantity: z.number().int(),
            unit_price: z.number().int(),
            line_total: z.number().int(),
            prep_minutes: z.number().int(),
          })
        ),
        total: z.number().int(),
        eta_minutes: z.number().int(),
        expires_at: z.string(),
        expires_in_seconds: z.number().int(),
        needs_extra_approval: z.boolean(),
        reasons: z.array(z.string()),
      },
    },
    async (args) => {
      try {
        const result = await previewOrder(userId, args, {
          source: isGenie ? "genie" : "mcp",
        });
        return toToolSuccess(result);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place an order using a single-use confirmation_id from preview_order. Re-checks restaurant status, diet, allergens, and cart version atomically. If needs_extra_approval is true, extra_approval: true is required after a second confirmation. Note: for external MCP clients, the server cannot cryptographically prove a human user said yes—clients must always obtain explicit human confirmation first.",
      inputSchema: {
        confirmation_id: z.string().uuid(),
        extra_approval: z.boolean().optional(),
      },
      outputSchema: OrderOutputSchema,
    },
    async (args) => {
      try {
        const result = await placeOrder(userId, args, {
          calledFromGenie: isGenie,
        });
        return toToolSuccess(result);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Get the current status, event history, and ETA for an order belonging to the authenticated user.",
      inputSchema: {
        order_id: z.string().uuid(),
      },
      outputSchema: OrderOutputSchema,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const result = await trackOrder(userId, args.order_id);
        return toToolSuccess(result);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description:
        "Cancel an order belonging to the authenticated user. Only allowed while status is PLACED or ACCEPTED.",
      inputSchema: {
        order_id: z.string().uuid(),
      },
      outputSchema: {
        cancelled: z.boolean(),
        order: OrderOutputSchema,
      },
    },
    async (args) => {
      try {
        const result = await cancelOrder(userId, args.order_id);
        return toToolSuccess(result);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  return server;
}
