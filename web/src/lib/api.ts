import type {
  CartView,
  MultiCartView,
  OrderPreview,
  OrderView,
  RestaurantSummary,
  ToolTraceEntry,
  UserContext,
} from "../types.ts";

export const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export function getApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export class ApiError extends Error {
  code: string;
  suggestions?: string[];
  details?: Record<string, unknown>;
  status: number;

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    suggestions?: string[],
    details?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.suggestions = suggestions;
    this.details = details;
  }
}

async function apiFetch<T>(
  path: string,
  token: string | null,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(getApiUrl(path), {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errObj = data?.error;
    throw new ApiError(
      errObj?.message || `Request failed (${res.status})`,
      res.status,
      errObj?.code || "API_ERROR",
      errObj?.suggestions,
      errObj?.details
    );
  }
  return data as T;
}

export const api = {
  signup(body: {
    name: string;
    password: string;
    email?: string;
    city?: string;
    diet?: string;
    allergens?: string[];
    defaultBudget?: number | null;
  }) {
    return apiFetch<{ token: string; user: UserContext }>(
      "/api/auth/signup",
      null,
      { method: "POST", body: JSON.stringify(body) }
    );
  },

  login(body: { email?: string; identifier?: string; password: string }) {
    return apiFetch<{ token: string; user: UserContext }>(
      "/api/auth/login",
      null,
      { method: "POST", body: JSON.stringify(body) }
    );
  },

  getProfile(token: string) {
    return apiFetch<UserContext>("/api/profile", token);
  },

  updateProfile(
    token: string,
    body: {
      name?: string;
      email?: string;
      diet?: string;
      allergens?: string[];
      defaultBudget?: number | null;
    }
  ) {
    return apiFetch<UserContext>("/api/profile", token, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  },

  updateAddress(
    token: string,
    body: { city: string; addressLine?: string; label?: string }
  ) {
    return apiFetch<UserContext>("/api/profile/address", token, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },

  setDefaultAddress(token: string, addressId: string) {
    return apiFetch<UserContext>(
      `/api/profile/address/${encodeURIComponent(addressId)}/default`,
      token,
      { method: "POST" }
    );
  },

  deleteAddress(token: string, addressId: string) {
    return apiFetch<UserContext>(
      `/api/profile/address/${encodeURIComponent(addressId)}`,
      token,
      { method: "DELETE" }
    );
  },

  searchRestaurants(token: string, params: Record<string, string | number | boolean | undefined>) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") sp.set(k, String(v));
    }
    return apiFetch<{
      city: string;
      total: number;
      restaurants: RestaurantSummary[];
    }>(`/api/restaurants?${sp.toString()}`, token);
  },

  getMenu(token: string, restaurantId: string, safeOnly = false) {
    return apiFetch<{
      restaurant: RestaurantSummary;
      dishes: Array<RestaurantSummary["matching_dishes"][number]>;
      effective_diet: string;
      blocked_allergens: string[];
    }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu?limit=50&safe_only=${safeOnly}`,
      token
    );
  },

  getCart(token: string) {
    return apiFetch<CartView>("/api/cart", token);
  },

  addToCart(
    token: string,
    body: {
      dish_id: string;
      quantity: number;
      mode?: "add" | "set";
      replace_restaurant?: boolean;
    }
  ) {
    return apiFetch<CartView>("/api/cart/items", token, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  clearCart(token: string) {
    return apiFetch<CartView>("/api/cart", token, { method: "DELETE" });
  },

  getMultiCart(token: string) {
    return apiFetch<MultiCartView>("/api/cart/multi", token);
  },

  addMultiCartItem(
    token: string,
    body: { dish_id: string; quantity: number; mode?: "add" | "set" }
  ) {
    return apiFetch<MultiCartView>("/api/cart/multi/items", token, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  clearMultiCart(token: string) {
    return apiFetch<MultiCartView>("/api/cart/multi", token, { method: "DELETE" });
  },

  placeMultiOrders(
    token: string,
    body: {
      extra_approval?: boolean;
      payment_method?: string;
      payment_ref?: string;
    }
  ) {
    return apiFetch<{ orders: OrderView[]; grand_total: number }>(
      "/api/orders/multi-place",
      token,
      { method: "POST", body: JSON.stringify(body) }
    );
  },

  previewOrder(token: string) {
    return apiFetch<OrderPreview>("/api/orders/preview", token, {
      method: "POST",
      body: JSON.stringify({}),
    });
  },

  placeOrder(
    token: string,
    confirmationId: string,
    extraApproval = false,
    payment?: { methodLabel?: string; paymentRef?: string }
  ) {
    return apiFetch<OrderView>("/api/orders", token, {
      method: "POST",
      body: JSON.stringify({
        confirmation_id: confirmationId,
        extra_approval: extraApproval,
        approve_from_ui: true,
        ...(payment?.methodLabel ? { payment_method: payment.methodLabel } : {}),
        ...(payment?.paymentRef ? { payment_ref: payment.paymentRef } : {}),
      }),
    });
  },

  listOrders(token: string) {
    return apiFetch<{ orders: OrderView[] }>("/api/orders", token);
  },

  cancelOrder(token: string, orderId: string) {
    return apiFetch<{ cancelled: boolean; order: OrderView }>(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      token,
      { method: "POST" }
    );
  },

  getUsualOrders(token: string) {
    return apiFetch<{
      usuals: Array<{
        dish_id: string;
        dish_name: string;
        restaurant_id: string;
        restaurant_name: string;
        price: number;
        order_count: number;
      }>;
    }>("/api/orders/usual", token);
  },

  getTimeSuggestions(token: string) {
    return apiFetch<{
      period: string;
      city: string;
      suggestions: Array<{
        dish_id: string;
        name: string;
        restaurant_id: string;
        restaurant_name: string;
        price: number;
        eta_minutes: number;
        rating: number;
      }>;
    }>("/api/restaurants/suggestions", token);
  },

  createGroup(
    token: string,
    title: string,
    billingMode: "HOST_PAYS" | "SPLIT_INDIVIDUAL" = "HOST_PAYS",
    restaurantId?: string
  ) {
    return apiFetch<Record<string, unknown>>("/api/groups", token, {
      method: "POST",
      body: JSON.stringify({
        title,
        billing_mode: billingMode,
        ...(restaurantId ? { restaurant_id: restaurantId } : {}),
      }),
    });
  },

  listGroupRestaurants(shareCode: string, query?: string) {
    const q = query ? `?query=${encodeURIComponent(query)}` : "";
    return apiFetch<{
      city: string;
      effective_diet: string;
      blocked_allergens: string[];
      restaurants: Array<{
        id: string;
        name: string;
        city: string;
        cuisine: string;
        rating: number;
        price_band: number;
        open_hours: string;
        safe_dishes_count: number;
      }>;
    }>(`/api/groups/${encodeURIComponent(shareCode)}/restaurants${q}`, null);
  },

  setGroupRestaurant(
    shareCode: string,
    restaurantId: string | null,
    clearItems = false
  ) {
    return apiFetch<Record<string, unknown>>(
      `/api/groups/${encodeURIComponent(shareCode)}/restaurant`,
      null,
      {
        method: "PUT",
        body: JSON.stringify({
          restaurant_id: restaurantId,
          clear_items: clearItems,
        }),
      }
    );
  },

  updateGroupBillingMode(
    token: string,
    shareCode: string,
    billingMode: "HOST_PAYS" | "SPLIT_INDIVIDUAL"
  ) {
    return apiFetch<Record<string, unknown>>(
      `/api/groups/${encodeURIComponent(shareCode)}/billing-mode`,
      token,
      { method: "PATCH", body: JSON.stringify({ billing_mode: billingMode }) }
    );
  },

  payGroupShare(
    shareCode: string,
    body: {
      participant_id: string;
      extra_approval?: boolean;
      payment_method?: string;
      payment_ref?: string;
    }
  ) {
    return apiFetch<{
      order_id: string;
      order_number: string;
      paid_amount: number;
      eta_minutes?: number;
      group: Record<string, unknown>;
    }>(`/api/groups/${encodeURIComponent(shareCode)}/pay-share`, null, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  listGroups(token: string) {
    return apiFetch<{ groups: Array<Record<string, unknown>> }>(
      "/api/groups",
      token
    );
  },

  getGroup(shareCode: string) {
    return apiFetch<Record<string, unknown>>(
      `/api/groups/${encodeURIComponent(shareCode)}`,
      null
    );
  },

  joinGroup(
    shareCode: string,
    body: { display_name: string; diet: string; allergens: string[] }
  ) {
    return apiFetch<{ participant_id: string; group: Record<string, unknown> }>(
      `/api/groups/${encodeURIComponent(shareCode)}/join`,
      null,
      { method: "POST", body: JSON.stringify(body) }
    );
  },

  searchGroupDishes(shareCode: string, query?: string, restaurantId?: string) {
    const sp = new URLSearchParams();
    if (query) sp.set("query", query);
    if (restaurantId) sp.set("restaurant_id", restaurantId);
    const qs = sp.toString();
    return apiFetch<{
      effective_diet: string;
      blocked_allergens: string[];
      dishes: Array<{
        id: string;
        name: string;
        restaurant_id: string;
        restaurant_name: string;
        veg_type: string;
        jain_friendly: boolean;
        spice_level: number;
        allergens: string[];
        price: number;
      }>;
    }>(`/api/groups/${encodeURIComponent(shareCode)}/dishes${qs ? `?${qs}` : ""}`, null);
  },

  addGroupItem(
    shareCode: string,
    body: { participant_id: string; dish_id: string; quantity: number }
  ) {
    return apiFetch<Record<string, unknown>>(
      `/api/groups/${encodeURIComponent(shareCode)}/items`,
      null,
      { method: "POST", body: JSON.stringify(body) }
    );
  },

  confirmGroupOrder(
    token: string,
    shareCode: string,
    extraApproval = false
  ) {
    return apiFetch<{ order_id: string; order_number: string }>(
      `/api/groups/${encodeURIComponent(shareCode)}/confirm`,
      token,
      {
        method: "POST",
        body: JSON.stringify({ extra_approval: extraApproval }),
      }
    );
  },

  listDineoutVenues(
    token: string,
    params: { query?: string; cuisine?: string; open_only?: boolean }
  ) {
    const sp = new URLSearchParams();
    if (params.query) sp.set("query", params.query);
    if (params.cuisine) sp.set("cuisine", params.cuisine);
    if (params.open_only) sp.set("open_only", "true");
    return apiFetch<{ city: string; venues: Array<Record<string, unknown>> }>(
      `/api/dineout/venues?${sp.toString()}`,
      token
    );
  },

  listDineoutBookings(token: string) {
    return apiFetch<{ bookings: Array<Record<string, unknown>> }>(
      "/api/dineout/bookings",
      token
    );
  },

  createDineoutBooking(
    token: string,
    body: {
      restaurant_id: string;
      party_size: number;
      booking_date: string;
      time_slot: string;
      dietary_notes?: string;
    }
  ) {
    return apiFetch<Record<string, unknown>>("/api/dineout/bookings", token, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  cancelDineoutBooking(token: string, bookingId: string) {
    return apiFetch<{ cancelled: boolean; id: string; status: string }>(
      `/api/dineout/bookings/${encodeURIComponent(bookingId)}/cancel`,
      token,
      { method: "POST" }
    );
  },

  preorderDineoutFood(
    token: string,
    bookingId: string,
    items: Array<{ dish_id: string; quantity: number }>
  ) {
    return apiFetch<Record<string, unknown>>(
      `/api/dineout/bookings/${encodeURIComponent(bookingId)}/preorder`,
      token,
      { method: "POST", body: JSON.stringify({ items }) }
    );
  },

  transcribeVoice(
    token: string,
    body: { audioBase64: string; mimeType: string; languageHint?: string }
  ) {
    return apiFetch<{ transcript: string; detectedLanguage: string }>(
      "/api/agent/transcribe",
      token,
      { method: "POST", body: JSON.stringify(body) }
    );
  },
};

export interface ChatStreamCallbacks {
  onToolStart?: (ev: { id: string; name: string; arguments: Record<string, unknown> }) => void;
  onToolResult?: (entry: ToolTraceEntry) => void;
  onCart?: (cart: CartView) => void;
  onPreview?: (preview: OrderPreview) => void;
  onOrder?: (order: OrderView) => void;
  onTextDelta?: (delta: string) => void;
  onDone?: (result: {
    reply: string;
    toolTrace: ToolTraceEntry[];
    detectedLanguage?: string;
    cart: CartView;
    preview: OrderPreview | null;
    order: OrderView | null;
  }) => void;
  onError?: (message: string) => void;
}

export async function streamGenieChat(
  token: string,
  body: {
    message: string;
    history: Array<{ role: "user" | "assistant"; content: string }>;
    extraApprovalConfirmed?: boolean;
    hinglishMode?: boolean;
    preferredLanguage?: string;
  },
  callbacks: ChatStreamCallbacks
): Promise<void> {
  const res = await fetch(getApiUrl("/api/agent/chat?stream=true"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Chat failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Missing response stream.");

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const lines = chunk.split("\n");
      let eventName = "";
      let dataStr = "";
      for (const line of lines) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;

      try {
        const parsed = JSON.parse(dataStr);
        if (eventName === "tool_start") callbacks.onToolStart?.(parsed);
        else if (eventName === "tool_result") callbacks.onToolResult?.(parsed.entry);
        else if (eventName === "cart") callbacks.onCart?.(parsed.cart);
        else if (eventName === "preview") callbacks.onPreview?.(parsed.preview);
        else if (eventName === "order") callbacks.onOrder?.(parsed.order);
        else if (eventName === "text_delta") callbacks.onTextDelta?.(parsed.delta);
        else if (eventName === "done") callbacks.onDone?.(parsed.result);
        else if (eventName === "error") callbacks.onError?.(parsed.message);
      } catch {
        // ignore malformed chunk
      }
    }
  }
}
