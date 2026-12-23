ALTER TABLE "group_sessions"
  ADD COLUMN "billing_mode" TEXT NOT NULL DEFAULT 'HOST_PAYS';

ALTER TABLE "group_participants"
  ADD COLUMN "paid_at" TIMESTAMPTZ(6),
  ADD COLUMN "payment_method" TEXT,
  ADD COLUMN "payment_ref" TEXT,
  ADD COLUMN "individual_order_id" UUID;

CREATE TABLE "multi_cart_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "dish_id" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "multi_cart_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "multi_cart_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "multi_cart_items_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "multi_cart_items_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "multi_cart_items_user_id_dish_id_key" ON "multi_cart_items"("user_id", "dish_id");
CREATE INDEX "idx_multi_cart_items_user" ON "multi_cart_items"("user_id");
