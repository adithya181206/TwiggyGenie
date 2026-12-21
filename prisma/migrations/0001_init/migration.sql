CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE "users" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "email" TEXT NOT NULL,
  "password_hash" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT 'Guest',
  "is_eval" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

CREATE TABLE "profiles" (
  "user_id" UUID NOT NULL,
  "diet" TEXT NOT NULL DEFAULT 'nonveg',
  "allergens" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "default_budget" INTEGER,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "profiles_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "profiles_diet_check" CHECK ("diet" IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  CONSTRAINT "profiles_default_budget_check" CHECK ("default_budget" IS NULL OR "default_budget" > 0)
);

CREATE TABLE "addresses" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "label" TEXT NOT NULL DEFAULT 'Home',
  "city" TEXT NOT NULL,
  "address_line" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "is_default" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "addresses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "addresses_city_check" CHECK ("city" IN ('Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'))
);

CREATE INDEX "idx_addresses_user_id" ON "addresses"("user_id");

CREATE TABLE "restaurants" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "cuisine" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "rating" DOUBLE PRECISION NOT NULL,
  "open_hours" TEXT NOT NULL,
  "is_open" BOOLEAN NOT NULL,
  "price_band" INTEGER NOT NULL,

  CONSTRAINT "restaurants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "restaurants_city_check" CHECK ("city" IN ('Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune')),
  CONSTRAINT "restaurants_rating_check" CHECK ("rating" >= 0 AND "rating" <= 5),
  CONSTRAINT "restaurants_price_band_check" CHECK ("price_band" BETWEEN 1 AND 4)
);

CREATE INDEX "idx_restaurants_city" ON "restaurants"("city");
CREATE INDEX "idx_restaurants_cuisine" ON "restaurants"("cuisine");
CREATE INDEX "idx_restaurants_is_open" ON "restaurants"("is_open");

CREATE TABLE "dishes" (
  "id" TEXT NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "veg_type" TEXT NOT NULL,
  "jain_friendly" BOOLEAN NOT NULL,
  "spice_level" INTEGER NOT NULL,
  "allergens" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "allergens_known" BOOLEAN NOT NULL DEFAULT true,
  "price" INTEGER NOT NULL,
  "prep_minutes" INTEGER NOT NULL,
  "rating" DOUBLE PRECISION NOT NULL,

  CONSTRAINT "dishes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dishes_veg_type_check" CHECK ("veg_type" IN ('veg', 'egg', 'nonveg')),
  CONSTRAINT "dishes_spice_level_check" CHECK ("spice_level" BETWEEN 0 AND 5),
  CONSTRAINT "dishes_price_check" CHECK ("price" > 0),
  CONSTRAINT "dishes_prep_minutes_check" CHECK ("prep_minutes" > 0),
  CONSTRAINT "dishes_rating_check" CHECK ("rating" >= 0 AND "rating" <= 5)
);

CREATE INDEX "idx_dishes_restaurant_id" ON "dishes"("restaurant_id");
CREATE INDEX "idx_dishes_veg_type" ON "dishes"("veg_type");
CREATE INDEX "idx_dishes_price" ON "dishes"("price");
CREATE INDEX "idx_dishes_spice_level" ON "dishes"("spice_level");

CREATE TABLE "carts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "restaurant_id" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "session_allergens" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "session_max_total" INTEGER,
  "session_diet" TEXT,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "carts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "carts_version_check" CHECK ("version" >= 1),
  CONSTRAINT "carts_session_max_total_check" CHECK ("session_max_total" IS NULL OR "session_max_total" > 0),
  CONSTRAINT "carts_session_diet_check" CHECK ("session_diet" IS NULL OR "session_diet" IN ('veg', 'jain', 'eggetarian', 'nonveg'))
);

CREATE UNIQUE INDEX "carts_user_id_key" ON "carts"("user_id");

CREATE TABLE "cart_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cart_id" UUID NOT NULL,
  "dish_id" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price" INTEGER NOT NULL,

  CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cart_items_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "cart_items_unit_price_check" CHECK ("unit_price" > 0)
);

CREATE UNIQUE INDEX "cart_items_cart_id_dish_id_key" ON "cart_items"("cart_id", "dish_id");
CREATE INDEX "idx_cart_items_cart_id" ON "cart_items"("cart_id");

CREATE TABLE "confirmations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "cart_id" UUID NOT NULL,
  "cart_version" INTEGER NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "items_snapshot" JSONB NOT NULL,
  "total_amount" INTEGER NOT NULL,
  "eta_minutes" INTEGER NOT NULL,
  "needs_extra_approval" BOOLEAN NOT NULL DEFAULT false,
  "reasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "source" TEXT NOT NULL DEFAULT 'mcp',
  "user_approved_after_preview" BOOLEAN NOT NULL DEFAULT false,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "used_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "confirmations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "confirmations_cart_version_check" CHECK ("cart_version" >= 1),
  CONSTRAINT "confirmations_total_amount_check" CHECK ("total_amount" > 0),
  CONSTRAINT "confirmations_eta_minutes_check" CHECK ("eta_minutes" > 0),
  CONSTRAINT "confirmations_source_check" CHECK ("source" IN ('mcp', 'genie'))
);

CREATE INDEX "idx_confirmations_user_id" ON "confirmations"("user_id", "id");

CREATE TABLE "orders" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "order_number" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "confirmation_id" UUID NOT NULL,
  "address_snapshot" JSONB NOT NULL,
  "status" TEXT NOT NULL,
  "total_amount" INTEGER NOT NULL,
  "eta_minutes" INTEGER NOT NULL,
  "next_transition_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "delivered_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "orders_status_check" CHECK ("status" IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  CONSTRAINT "orders_total_amount_check" CHECK ("total_amount" > 0),
  CONSTRAINT "orders_eta_minutes_check" CHECK ("eta_minutes" > 0)
);

CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("order_number");
CREATE UNIQUE INDEX "orders_confirmation_id_key" ON "orders"("confirmation_id");
CREATE INDEX "idx_orders_user_created" ON "orders"("user_id", "created_at" DESC);
CREATE INDEX "idx_orders_status_transition" ON "orders"("status", "next_transition_at");

CREATE TABLE "order_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "order_id" UUID NOT NULL,
  "dish_id" TEXT NOT NULL,
  "dish_name" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price" INTEGER NOT NULL,
  "line_total" INTEGER NOT NULL,

  CONSTRAINT "order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_items_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "order_items_unit_price_check" CHECK ("unit_price" > 0),
  CONSTRAINT "order_items_line_total_check" CHECK ("line_total" > 0)
);

CREATE INDEX "idx_order_items_order_id" ON "order_items"("order_id");

CREATE TABLE "order_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "order_id" UUID NOT NULL,
  "status" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "order_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_events_status_check" CHECK ("status" IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'))
);

CREATE INDEX "idx_order_events_order_id" ON "order_events"("order_id", "created_at" ASC);

ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "carts" ADD CONSTRAINT "carts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "carts" ADD CONSTRAINT "carts_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "confirmations" ADD CONSTRAINT "confirmations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "confirmations" ADD CONSTRAINT "confirmations_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "confirmations" ADD CONSTRAINT "confirmations_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_confirmation_id_fkey" FOREIGN KEY ("confirmation_id") REFERENCES "confirmations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
