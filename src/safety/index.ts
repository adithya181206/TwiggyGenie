export * from "./diet.js";
export * from "./allergens.js";
export * from "./budget.js";
export * from "./injection.js";

import { checkDishAllergens, type AllergenCheckInput } from "./allergens.js";
import { getDietBlockReason, type DietType } from "./diet.js";

export interface DishSafetyCheckResult {
  safe: boolean;
  reasons: string[];
  unknownAllergens: boolean;
}

export function checkDishSafety(
  dish: AllergenCheckInput & { vegType: string; jainFriendly: boolean },
  effectiveDiet: DietType,
  blockedAllergens: readonly string[]
): DishSafetyCheckResult {
  const reasons: string[] = [];
  const dietReason = getDietBlockReason(dish, effectiveDiet);
  if (dietReason) reasons.push(dietReason);

  const allergenResult = checkDishAllergens(dish, blockedAllergens);
  if (!allergenResult.safe && allergenResult.reason) {
    reasons.push(allergenResult.reason);
  }

  return {
    safe: reasons.length === 0,
    reasons,
    unknownAllergens: allergenResult.unknownData,
  };
}
