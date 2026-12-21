import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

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
