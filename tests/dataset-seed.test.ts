import { describe, expect, it } from "vitest";
import { loadAndValidateDataset, VALID_CITIES } from "../src/db/dataset.js";

describe("Dataset validation", () => {
  it("loads and validates all 120 restaurants and 3,000 dishes with expected distributions", () => {
    const { restaurants, dishes } = loadAndValidateDataset();

    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);

    for (const city of VALID_CITIES) {
      expect(restaurants.filter((r) => r.city === city)).toHaveLength(20);
    }

    expect(restaurants.filter((r) => !r.is_open)).toHaveLength(9);
    expect(dishes.filter((d) => d.allergens.length === 0)).toHaveLength(875);

    const spiceLevels = new Set(dishes.map((d) => d.spice_level));
    expect([...spiceLevels].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
