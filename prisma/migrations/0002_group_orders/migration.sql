CREATE TABLE "group_sessions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "share_code" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT 'Group Order',
  "owner_user_id" UUID NOT NULL,
  "restaurant_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "order_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "group_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "group_sessions_status_check" CHECK ("status" IN ('OPEN', 'ORDERED'))
);

CREATE UNIQUE INDEX "group_sessions_share_code_key" ON "group_sessions"("share_code");
CREATE INDEX "idx_group_sessions_owner" ON "group_sessions"("owner_user_id");

CREATE TABLE "group_participants" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_id" UUID NOT NULL,
  "display_name" TEXT NOT NULL,
  "diet" TEXT NOT NULL DEFAULT 'nonveg',
  "allergens" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "group_participants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "group_participants_diet_check" CHECK ("diet" IN ('veg', 'jain', 'eggetarian', 'nonveg'))
);

CREATE INDEX "idx_group_participants_group" ON "group_participants"("group_id");

CREATE TABLE "group_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_id" UUID NOT NULL,
  "participant_id" UUID NOT NULL,
  "dish_id" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unit_price" INTEGER NOT NULL,

  CONSTRAINT "group_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "group_items_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "group_items_unit_price_check" CHECK ("unit_price" > 0)
);

CREATE UNIQUE INDEX "group_items_group_id_participant_id_dish_id_key" ON "group_items"("group_id", "participant_id", "dish_id");
CREATE INDEX "idx_group_items_group" ON "group_items"("group_id");

ALTER TABLE "group_sessions" ADD CONSTRAINT "group_sessions_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_sessions" ADD CONSTRAINT "group_sessions_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "group_participants" ADD CONSTRAINT "group_participants_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "group_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_items" ADD CONSTRAINT "group_items_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "group_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_items" ADD CONSTRAINT "group_items_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "group_participants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_items" ADD CONSTRAINT "group_items_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
