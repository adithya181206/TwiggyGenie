export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export type SupportedCity =
  | "Bengaluru"
  | "Mumbai"
  | "Delhi"
  | "Hyderabad"
  | "Chennai"
  | "Pune";

export interface UserContext {
  user: {
    id: string;
    email: string;
    name: string;
    isEval: boolean;
  };
  profile: {
    diet: DietType;
    allergens: string[];
    defaultBudget: number | null;
  };
  defaultAddress: {
    id: string;
    label: string;
    city: SupportedCity;
    addressLine: string;
    lat: number;
    lng: number;
  };
  addresses?: Array<{
    id: string;
    label: string;
    city: SupportedCity;
    addressLine: string;
    lat: number;
    lng: number;
    isDefault: boolean;
  }>;
}

export interface DishSummary {
  id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  tags: string[];
  safe?: boolean;
  blocked_reason?: string | null;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: number;
  open_hours: string;
  is_open: boolean;
  open_now: boolean;
  distance_km: number;
  travel_minutes: number;
  eta_minutes: number;
  matching_dishes_count: number;
  matching_dishes: DishSummary[];
}

export interface CartItemView {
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
}

export interface CartView {
  cart_id: string | null;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
    open_now: boolean;
  } | null;
  items: CartItemView[];
  total: number;
  eta_minutes: number | null;
  session_constraints: {
    diet: string | null;
    allergens: string[];
    max_total: number | null;
  };
  warnings: string[];
}

export interface MultiCartBucket {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    open_now: boolean;
  };
  items: Array<CartItemView & { source: "primary" | "multi" }>;
  subtotal: number;
  eta_minutes: number;
}

export interface MultiCartView {
  primary_cart: CartView;
  buckets: MultiCartBucket[];
  restaurant_count: number;
  total_items: number;
  grand_total: number;
  needs_extra_approval: boolean;
  approval_reasons: string[];
}

export interface OrderPreview {
  confirmation_id: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  itemised_bill: Array<{
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    prep_minutes: number;
  }>;
  total: number;
  eta_minutes: number;
  expires_at: string;
  expires_in_seconds: number;
  needs_extra_approval: boolean;
  reasons: string[];
}

export interface OrderView {
  order_id: string;
  order_number: string;
  status:
    | "PLACED"
    | "ACCEPTED"
    | "PREPARING"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "CANCELLED";
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  items: Array<{
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number;
  history: Array<{
    status: string;
    note: string;
    timestamp: string;
  }>;
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
  delivered_at: string | null;
}

export interface ToolTraceEntry {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  latencyMs: number;
}

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  toolTrace?: ToolTraceEntry[];
  dishes?: DishSummary[];
  preview?: OrderPreview | null;
  order?: OrderView | null;
  streaming?: boolean;
}
