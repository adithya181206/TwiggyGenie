import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { closePool, withTransaction } from "./pool.js";
import { runMigrations } from "./migrate.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const VALID_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export const VALID_ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

export const RestaurantSeedSchema = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.enum(VALID_CITIES),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

export const DishSeedSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(VALID_ALLERGENS)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export type RestaurantSeed = z.infer<typeof RestaurantSeedSchema>;
export type DishSeed = z.infer<typeof DishSeedSchema>;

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

export function loadAndValidateDataset(dataDir?: string): {
  restaurants: RestaurantSeed[];
  dishes: DishSeed[];
} {
  const baseDir =
    dataDir ?? path.resolve(__dirname, "../../data/twiggy_genie_v1");
  const restaurantsRaw = JSON.parse(
    fs.readFileSync(path.join(baseDir, "restaurants.json"), "utf8")
  );
  const dishesRaw = JSON.parse(
    fs.readFileSync(path.join(baseDir, "dishes.json"), "utf8")
  );

  const restaurants = z.array(RestaurantSeedSchema).parse(restaurantsRaw);
  const restaurantIds = new Set(restaurants.map((r) => r.id));

  const dishes = z.array(DishSeedSchema).parse(dishesRaw);
  for (const dish of dishes) {
    if (!restaurantIds.has(dish.restaurant_id)) {
      throw new Error(
        `Dish ${dish.id} references unknown restaurant_id ${dish.restaurant_id}`
      );
    }
  }

  return { restaurants, dishes };
}

export async function seedDatabase(dataDir?: string): Promise<SeedCounts> {
  await runMigrations();
  const { restaurants, dishes } = loadAndValidateDataset(dataDir);

  const result = await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
       SELECT * FROM UNNEST(
         $1::text[],
         $2::text[],
         $3::text[],
         $4::text[],
         $5::text[],
         $6::double precision[],
         $7::double precision[],
         $8::numeric[],
         $9::text[],
         $10::boolean[],
         $11::integer[]
       )
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         city = EXCLUDED.city,
         cuisine = EXCLUDED.cuisine,
         description = EXCLUDED.description,
         lat = EXCLUDED.lat,
         lng = EXCLUDED.lng,
         rating = EXCLUDED.rating,
         open_hours = EXCLUDED.open_hours,
         is_open = EXCLUDED.is_open,
         price_band = EXCLUDED.price_band`,
      [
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
        restaurants.map((r) => r.price_band),
      ]
    );

    const BATCH_SIZE = 500;
    for (let i = 0; i < dishes.length; i += BATCH_SIZE) {
      const batch = dishes.slice(i, i + BATCH_SIZE);
      await client.query(
        `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, allergens_known, price, prep_minutes, rating)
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
           $10::numeric[]
         ) AS u(id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_csv, price, prep_minutes, rating)
         ON CONFLICT (id) DO UPDATE SET
           restaurant_id = EXCLUDED.restaurant_id,
           name = EXCLUDED.name,
           veg_type = EXCLUDED.veg_type,
           jain_friendly = EXCLUDED.jain_friendly,
           spice_level = EXCLUDED.spice_level,
           allergens = EXCLUDED.allergens,
           allergens_known = true,
           price = EXCLUDED.price,
           prep_minutes = EXCLUDED.prep_minutes,
           rating = EXCLUDED.rating`,
        [
          batch.map((d) => d.id),
          batch.map((d) => d.restaurant_id),
          batch.map((d) => d.name),
          batch.map((d) => d.veg_type),
          batch.map((d) => d.jain_friendly),
          batch.map((d) => d.spice_level),
          batch.map((d) => d.allergens.join(",")),
          batch.map((d) => d.price),
          batch.map((d) => d.prep_minutes),
          batch.map((d) => d.rating),
        ]
      );
    }

    const rCountRes = await client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM restaurants"
    );
    const dCountRes = await client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM dishes"
    );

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
      dbRestaurantsCount: Number(rCountRes.rows[0].count),
      dbDishesCount: Number(dCountRes.rows[0].count),
    };
  });

  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  seedDatabase()
    .then(async (counts) => {
      console.log("Seed completed and verified:");
      console.log(JSON.stringify(counts, null, 2));
      await closePool();
    })
    .catch(async (err) => {
      console.error("Seed failed:", err);
      await closePool();
      process.exit(1);
    });
}
