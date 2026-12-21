import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { loadAndValidateDataset } from "../src/db/dataset.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);

export interface SeedCounts {
  restaurantsTotal: number;
  restaurantsByCity: Record<string, number>;
  restaurantsOpen: number;
  restaurantsClosed: number;
  dishesTotal: number;
  dishesByVegType: Record<string, number>;
  dishesJainFriendly: number;
  dishesEmptyAllergens: number;
  dbRestaurantsCount: number;
  dbDishesCount: number;
}

export async function seedDatabase(
  prismaClient?: PrismaClient,
  dataDir?: string
): Promise<SeedCounts> {
  const prisma = prismaClient ?? new PrismaClient();
  const shouldDisconnect = !prismaClient;

  try {
    const { restaurants, dishes } = loadAndValidateDataset(dataDir);

    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(
          `INSERT INTO "restaurants" ("id", "name", "city", "cuisine", "description", "lat", "lng", "rating", "open_hours", "is_open", "price_band")
           SELECT * FROM UNNEST(
             $1::text[],
             $2::text[],
             $3::text[],
             $4::text[],
             $5::text[],
             $6::double precision[],
             $7::double precision[],
             $8::double precision[],
             $9::text[],
             $10::boolean[],
             $11::integer[]
           )
           ON CONFLICT ("id") DO UPDATE SET
             "name" = EXCLUDED."name",
             "city" = EXCLUDED."city",
             "cuisine" = EXCLUDED."cuisine",
             "description" = EXCLUDED."description",
             "lat" = EXCLUDED."lat",
             "lng" = EXCLUDED."lng",
             "rating" = EXCLUDED."rating",
             "open_hours" = EXCLUDED."open_hours",
             "is_open" = EXCLUDED."is_open",
             "price_band" = EXCLUDED."price_band"`,
          restaurants.map((r) => r.id),
          restaurants.map((r) => r.name),
          restaurants.map((r) => r.city),
          restaurants.map((r) => r.cuisine),
          restaurants.map((r) => r.description),
          restaurants.map((r) => r.lat),
          restaurants.map((r) => r.lng),
          restaurants.map((r) => r.rating),
          restaurants.map((r) => r.open_hours),
          restaurants.map((r) => r.is_open),
          restaurants.map((r) => r.price_band)
        );

        const BATCH_SIZE = 500;
        for (let i = 0; i < dishes.length; i += BATCH_SIZE) {
          const batch = dishes.slice(i, i + BATCH_SIZE);
          await tx.$executeRawUnsafe(
            `INSERT INTO "dishes" ("id", "restaurant_id", "name", "veg_type", "jain_friendly", "spice_level", "allergens", "allergens_known", "price", "prep_minutes", "rating")
             SELECT
               u.id,
               u.restaurant_id,
               u.name,
               u.veg_type,
               u.jain_friendly,
               u.spice_level,
               CASE WHEN u.allergens_csv = '' THEN ARRAY[]::text[] ELSE string_to_array(u.allergens_csv, ',') END,
               true,
               u.price,
               u.prep_minutes,
               u.rating
             FROM UNNEST(
               $1::text[],
               $2::text[],
               $3::text[],
               $4::text[],
               $5::boolean[],
               $6::integer[],
               $7::text[],
               $8::integer[],
               $9::integer[],
               $10::double precision[]
             ) AS u(id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_csv, price, prep_minutes, rating)
             ON CONFLICT ("id") DO UPDATE SET
               "restaurant_id" = EXCLUDED."restaurant_id",
               "name" = EXCLUDED."name",
               "veg_type" = EXCLUDED."veg_type",
               "jain_friendly" = EXCLUDED."jain_friendly",
               "spice_level" = EXCLUDED."spice_level",
               "allergens" = EXCLUDED."allergens",
               "allergens_known" = true,
               "price" = EXCLUDED."price",
               "prep_minutes" = EXCLUDED."prep_minutes",
               "rating" = EXCLUDED."rating"`,
            batch.map((d) => d.id),
            batch.map((d) => d.restaurant_id),
            batch.map((d) => d.name),
            batch.map((d) => d.veg_type),
            batch.map((d) => d.jain_friendly),
            batch.map((d) => d.spice_level),
            batch.map((d) => d.allergens.join(",")),
            batch.map((d) => d.price),
            batch.map((d) => d.prep_minutes),
            batch.map((d) => d.rating)
          );
        }
      },
      { timeout: 30000 }
    );

    const [dbRestaurantsCount, dbDishesCount] = await Promise.all([
      prisma.restaurant.count(),
      prisma.dish.count(),
    ]);

    // Seed demo test login idempotently for UI & incognito testing
    const demoEmail = "demo@twiggy.dev";
    const existingDemo = await prisma.user.findUnique({
      where: { email: demoEmail },
    });
    if (!existingDemo) {
      const passwordHash = await bcrypt.hash("DemoPass123!", 10);
      await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            email: demoEmail,
            passwordHash,
            name: "Demo Diner",
            isEval: false,
          },
        });
        await tx.profile.create({
          data: {
            userId: u.id,
            diet: "veg",
            allergens: ["peanut"],
            defaultBudget: 500,
          },
        });
        await tx.address.create({
          data: {
            userId: u.id,
            label: "Home",
            city: "Bengaluru",
            addressLine: "MG Road City Centre, Bengaluru",
            lat: 12.96801,
            lng: 77.5871,
            isDefault: true,
          },
        });
        const cart = await tx.cart.create({ data: { userId: u.id } });
        const conf = await tx.confirmation.create({
          data: {
            userId: u.id,
            cartId: cart.id,
            cartVersion: 1,
            restaurantId: "R001",
            itemsSnapshot: [
              {
                dish_id: "D0001",
                dish_name: "Mysore Masala Dosa",
                quantity: 1,
                unit_price: 343,
                line_total: 343,
              },
            ],
            totalAmount: 343,
            etaMinutes: 22,
            expiresAt: new Date(),
            usedAt: new Date(),
          },
        });
        await tx.order.create({
          data: {
            orderNumber: "TWG-DEMO-1001",
            userId: u.id,
            restaurantId: "R001",
            confirmationId: conf.id,
            addressSnapshot: {
              label: "Home",
              city: "Bengaluru",
              addressLine: "MG Road City Centre, Bengaluru",
              lat: 12.96801,
              lng: 77.5871,
            },
            status: "DELIVERED",
            totalAmount: 343,
            etaMinutes: 22,
            deliveredAt: new Date(),
            items: {
              create: {
                dishId: "D0001",
                dishName: "Mysore Masala Dosa",
                quantity: 1,
                unitPrice: 343,
                lineTotal: 343,
              },
            },
            events: {
              create: [
                { status: "PLACED", note: "Order placed." },
                { status: "DELIVERED", note: "Order delivered." },
              ],
            },
          },
        });
      });
    }

    const restaurantsByCity: Record<string, number> = {};
    for (const r of restaurants) {
      restaurantsByCity[r.city] = (restaurantsByCity[r.city] ?? 0) + 1;
    }

    const dishesByVegType: Record<string, number> = {};
    for (const d of dishes) {
      dishesByVegType[d.veg_type] = (dishesByVegType[d.veg_type] ?? 0) + 1;
    }

    return {
      restaurantsTotal: restaurants.length,
      restaurantsByCity,
      restaurantsOpen: restaurants.filter((r) => r.is_open).length,
      restaurantsClosed: restaurants.filter((r) => !r.is_open).length,
      dishesTotal: dishes.length,
      dishesByVegType,
      dishesJainFriendly: dishes.filter((d) => d.jain_friendly).length,
      dishesEmptyAllergens: dishes.filter((d) => d.allergens.length === 0)
        .length,
      dbRestaurantsCount,
      dbDishesCount,
    };
  } finally {
    if (shouldDisconnect) {
      await prisma.$disconnect();
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  seedDatabase()
    .then((counts) => {
      console.log("Prisma seed completed and verified against PostgreSQL:");
      console.log(JSON.stringify(counts, null, 2));
    })
    .catch((err) => {
      console.error("Prisma seed failed:", err);
      process.exit(1);
    });
}
