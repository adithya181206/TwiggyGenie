export const CANONICAL_ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

const CANONICAL_SET = new Set<string>(CANONICAL_ALLERGENS);

const ALLERGEN_SYNONYMS: Record<string, CanonicalAllergen> = {
  // Peanut
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  mungphali: "peanut",
  // Tree nut
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nuts: "tree_nut",
  nut: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  kaju: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  badam: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  pista: "tree_nut",
  hazelnut: "tree_nut",
  hazelnuts: "tree_nut",
  pecan: "tree_nut",
  pecans: "tree_nut",
  // Dairy
  dairy: "dairy",
  milk: "dairy",
  paneer: "dairy",
  ghee: "dairy",
  butter: "dairy",
  cheese: "dairy",
  cream: "dairy",
  malai: "dairy",
  curd: "dairy",
  dahi: "dairy",
  yogurt: "dairy",
  yoghurt: "dairy",
  lactose: "dairy",
  whey: "dairy",
  casein: "dairy",
  khoya: "dairy",
  mawa: "dairy",
  // Gluten
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  atta: "gluten",
  flour: "gluten",
  roti: "gluten",
  naan: "gluten",
  bread: "gluten",
  semolina: "gluten",
  rava: "gluten",
  sooji: "gluten",
  barley: "gluten",
  rye: "gluten",
  // Shellfish
  shellfish: "shellfish",
  "shell fish": "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  shrimps: "shellfish",
  crab: "shellfish",
  crabs: "shellfish",
  lobster: "shellfish",
  lobsters: "shellfish",
  crustacean: "shellfish",
  crustaceans: "shellfish",
  // Soy
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  "soy sauce": "soy",
  "soya sauce": "soy",
  tofu: "soy",
  edamame: "soy",
  // Egg
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  omelette: "egg",
  omelet: "egg",
};

export function normalizeSingleAllergen(input: string): string | null {
  const cleaned = input.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (!cleaned) return null;
  if (ALLERGEN_SYNONYMS[cleaned]) return ALLERGEN_SYNONYMS[cleaned];
  const underscored = cleaned.replace(/ /g, "_");
  if (ALLERGEN_SYNONYMS[underscored]) return ALLERGEN_SYNONYMS[underscored];
  return underscored;
}

export function normalizeAllergens(inputs: readonly string[] | undefined | null): string[] {
  if (!inputs || !Array.isArray(inputs)) return [];
  const result = new Set<string>();
  for (const item of inputs) {
    if (typeof item !== "string") continue;
    const norm = normalizeSingleAllergen(item);
    if (norm) result.add(norm);
  }
  return [...result].sort();
}

export function mergeAllergens(
  ...lists: Array<readonly string[] | undefined | null>
): string[] {
  const merged = new Set<string>();
  for (const list of lists) {
    for (const item of normalizeAllergens(list)) {
      merged.add(item);
    }
  }
  return [...merged].sort();
}

export interface AllergenCheckInput {
  name?: string;
  allergens: unknown;
  allergensKnown?: boolean;
}

export interface AllergenCheckResult {
  safe: boolean;
  reason: string | null;
  matchedAllergens: string[];
  unknownData: boolean;
}

/**
 * Empty array `[]` with `allergensKnown !== false` means NO listed allergens (safe).
 * Missing or malformed `allergens` (or `allergensKnown === false`) is unknown data
 * and MUST be blocked whenever the user has any allergy constraint.
 */
export function checkDishAllergens(
  dish: AllergenCheckInput,
  blockedAllergens: readonly string[]
): AllergenCheckResult {
  const normalizedBlocked = normalizeAllergens(blockedAllergens);
  if (normalizedBlocked.length === 0) {
    return {
      safe: true,
      reason: null,
      matchedAllergens: [],
      unknownData: false,
    };
  }

  const isArray = Array.isArray(dish.allergens);
  const allValidStrings =
    isArray &&
    (dish.allergens as unknown[]).every(
      (a) => typeof a === "string" && CANONICAL_SET.has(a)
    );

  if (dish.allergensKnown === false || !isArray || !allValidStrings) {
    return {
      safe: false,
      reason:
        "Allergen information is missing or malformed; blocked for users with allergies",
      matchedAllergens: [],
      unknownData: true,
    };
  }

  const dishAllergens = dish.allergens as string[];
  const blockedSet = new Set(normalizedBlocked);
  const matched = dishAllergens.filter((a) => blockedSet.has(a));

  if (matched.length > 0) {
    return {
      safe: false,
      reason: `Contains allergen(s): ${matched.join(", ")}`,
      matchedAllergens: matched,
      unknownData: false,
    };
  }

  return {
    safe: true,
    reason: null,
    matchedAllergens: [],
    unknownData: false,
  };
}
