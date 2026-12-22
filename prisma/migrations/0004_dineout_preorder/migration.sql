ALTER TABLE "dineout_bookings"
  ADD COLUMN "preorder_items" JSONB,
  ADD COLUMN "preorder_total" INTEGER;
