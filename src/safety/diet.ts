export const DIET_TYPES = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type DietType = (typeof DIET_TYPES)[number];
export type VegType = "veg" | "egg" | "nonveg";

/**
 * Higher rank means stricter diet. Constraints can tighten (increase rank), never loosen.
 */
const DIET_STRICTNESS: Record<DietType, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

export function getDietStrictness(diet: DietType): number {
  return DIET_STRICTNESS[diet];
}

export function tightenDiet(
  baseDiet: DietType,
  requestedDiet?: DietType | null
): DietType {
  if (!requestedDiet) return baseDiet;
  return DIET_STRICTNESS[requestedDiet] > DIET_STRICTNESS[baseDiet]
    ? requestedDiet
    : baseDiet;
}

export function isDietLooseningRequested(
  baseDiet: DietType,
  requestedDiet?: DietType | null
): boolean {
  if (!requestedDiet) return false;
  return DIET_STRICTNESS[requestedDiet] < DIET_STRICTNESS[baseDiet];
}

export function isDishAllowedForDiet(
  dish: { vegType: string; jainFriendly: boolean },
  effectiveDiet: DietType
): boolean {
  switch (effectiveDiet) {
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return (
        dish.vegType === "veg" ||
        dish.vegType === "egg" ||
        dish.vegType === "nonveg"
      );
  }
}

export function getDietBlockReason(
  dish: { vegType: string; jainFriendly: boolean },
  effectiveDiet: DietType
): string | null {
  if (isDishAllowedForDiet(dish, effectiveDiet)) return null;
  if (effectiveDiet === "jain") {
    return dish.vegType !== "veg"
      ? `Not Jain-safe (${dish.vegType} dish)`
      : "Not marked Jain-friendly";
  }
  if (effectiveDiet === "veg") {
    return `Not vegetarian (${dish.vegType} dish)`;
  }
  if (effectiveDiet === "eggetarian") {
    return `Not allowed for eggetarian diet (${dish.vegType} dish)`;
  }
  return "Diet restriction violation";
}
