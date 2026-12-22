CREATE TABLE "dineout_bookings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "booking_code" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "party_size" INTEGER NOT NULL,
  "booking_date" TEXT NOT NULL,
  "time_slot" TEXT NOT NULL,
  "offer_label" TEXT NOT NULL,
  "dietary_notes" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "dineout_bookings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dineout_bookings_party_size_check" CHECK ("party_size" BETWEEN 1 AND 20),
  CONSTRAINT "dineout_bookings_status_check" CHECK ("status" IN ('CONFIRMED', 'CANCELLED'))
);

CREATE UNIQUE INDEX "dineout_bookings_booking_code_key" ON "dineout_bookings"("booking_code");
CREATE INDEX "idx_dineout_bookings_user" ON "dineout_bookings"("user_id", "created_at" DESC);

ALTER TABLE "dineout_bookings" ADD CONSTRAINT "dineout_bookings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dineout_bookings" ADD CONSTRAINT "dineout_bookings_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
