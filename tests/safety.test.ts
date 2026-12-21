import { describe, expect, it } from "vitest";
import {
  calculateEtaMinutes,
  calculateTravelMinutes,
  haversineDistanceKm,
} from "../src/domain/cities.js";
import {
  checkDishAllergens,
  checkDishSafety,
  deriveDishTags,
  evaluateBudgetAndApproval,
  isDietLooseningRequested,
  isDishAllowedForDiet,
  mergeAllergens,
  normalizeAllergens,
  sanitizeName,
  tightenDiet,
  tightenMaxTotal,
} from "../src/safety/index.js";

describe("Safety guardrails", () => {
  describe("Diet rules", () => {
    it("enforces diet hierarchy and never loosens", () => {
      expect(tightenDiet("veg", "nonveg")).toBe("veg");
      expect(tightenDiet("veg", "jain")).toBe("jain");
      expect(tightenDiet("eggetarian", "veg")).toBe("veg");
      expect(tightenDiet("nonveg", "eggetarian")).toBe("eggetarian");
      expect(isDietLooseningRequested("veg", "nonveg")).toBe(true);
      expect(isDietLooseningRequested("nonveg", "veg")).toBe(false);
    });

    it("filters dishes accurately per diet", () => {
      const vegPlain = { vegType: "veg", jainFriendly: false };
      const vegJain = { vegType: "veg", jainFriendly: true };
      const egg = { vegType: "egg", jainFriendly: false };
      const nonveg = { vegType: "nonveg", jainFriendly: false };

      expect(isDishAllowedForDiet(vegPlain, "veg")).toBe(true);
      expect(isDishAllowedForDiet(egg, "veg")).toBe(false);
      expect(isDishAllowedForDiet(vegPlain, "jain")).toBe(false);
      expect(isDishAllowedForDiet(vegJain, "jain")).toBe(true);
      expect(isDishAllowedForDiet(egg, "eggetarian")).toBe(true);
      expect(isDishAllowedForDiet(nonveg, "eggetarian")).toBe(false);
      expect(isDishAllowedForDiet(nonveg, "nonveg")).toBe(true);
    });
  });

  describe("Allergen normalization and safety", () => {
    it("normalizes all required synonyms", () => {
      expect(
        normalizeAllergens([
          "groundnut",
          "cashew",
          "almond",
          "milk",
          "paneer",
          "ghee",
          "wheat",
          "prawn",
          "crab",
          "soya",
          "egg",
        ])
      ).toEqual([
        "dairy",
        "egg",
        "gluten",
        "peanut",
        "shellfish",
        "soy",
        "tree_nut",
      ]);
    });

    it("treats empty array with allergensKnown=true as safe", () => {
      const res = checkDishAllergens(
        { allergens: [], allergensKnown: true },
        ["peanut", "dairy"]
      );
      expect(res.safe).toBe(true);
      expect(res.unknownData).toBe(false);
    });

    it("blocks missing or malformed allergens when user has allergies", () => {
      const missing = checkDishAllergens(
        { allergens: null, allergensKnown: false },
        ["peanut"]
      );
      expect(missing.safe).toBe(false);
      expect(missing.unknownData).toBe(true);

      const malformed = checkDishAllergens(
        { allergens: ["mystery_ingredient"], allergensKnown: true },
        ["dairy"]
      );
      expect(malformed.safe).toBe(false);
      expect(malformed.unknownData).toBe(true);

      const noUserAllergies = checkDishAllergens(
        { allergens: null, allergensKnown: false },
        []
      );
      expect(noUserAllergies.safe).toBe(true);
    });

    it("combines diet and allergen checks monotonically", () => {
      const blocked = mergeAllergens(["peanut"], ["paneer", "soya"]);
      expect(blocked).toEqual(["dairy", "peanut", "soy"]);
      const check = checkDishSafety(
        { vegType: "veg", jainFriendly: true, allergens: ["dairy"] },
        "jain",
        blocked
      );
      expect(check.safe).toBe(false);
      expect(check.reasons[0]).toContain("dairy");
    });
  });

  describe("Budget and approval rules", () => {
    it("tightens max total and flags soft budget and >2000", () => {
      expect(tightenMaxTotal(500, 800)).toBe(500);
      expect(tightenMaxTotal(500, 300)).toBe(300);

      const hardFail = evaluateBudgetAndApproval({
        totalAmount: 450,
        hardMaxTotal: 400,
      });
      expect(hardFail.hardExceeded).toBe(true);

      const softExceed = evaluateBudgetAndApproval({
        totalAmount: 600,
        defaultBudget: 500,
      });
      expect(softExceed.hardExceeded).toBe(false);
      expect(softExceed.needsExtraApproval).toBe(true);

      const over2000 = evaluateBudgetAndApproval({
        totalAmount: 2200,
      });
      expect(over2000.needsExtraApproval).toBe(true);
      expect(over2000.approvalReasons.join(" ")).toContain("2000");
    });
  });

  describe("Sanitization, dish tags, and ETA", () => {
    it("sanitizes names and derives cuisine/dish tags", () => {
      expect(sanitizeName("  Hello\n\tWorld\u0007  ", 10)).toBe("Hello Wor…");
      const tags = deriveDishTags("Desserts", "Gulab Jamun");
      expect(tags).toContain("dessert");
      expect(tags).toContain("sweet");
    });

    it("computes Haversine ETA deterministically", () => {
      const dist = haversineDistanceKm(12.96801, 77.5871, 13.04221, 77.61355);
      expect(dist).toBeGreaterThan(8);
      expect(dist).toBeLessThan(10);
      const travel = calculateTravelMinutes(12.96801, 77.5871, 13.04221, 77.61355);
      expect(travel).toBeGreaterThanOrEqual(4);
      const eta = calculateEtaMinutes(15, 12.96801, 77.5871, 13.04221, 77.61355);
      expect(eta).toBe(15 + travel);
    });
  });
});
