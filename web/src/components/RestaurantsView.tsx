import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Clock,
  Flame,
  Layers,
  Plus,
  Search,
  Star,
} from "lucide-react";
import { api, ApiError } from "../lib/api.ts";
import type { DishSummary, RestaurantSummary } from "../types.ts";

const CUISINES = [
  "",
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Desserts",
  "Healthy",
  "Seafood",
];

export function RestaurantsView({
  token,
  multiRestaurantMode,
  onToggleMultiRestaurant,
  onAddToCart,
  onAddToMultiCart,
}: {
  token: string;
  multiRestaurantMode: boolean;
  onToggleMultiRestaurant: (next: boolean) => void;
  onAddToCart: (dishId: string, replaceRestaurant?: boolean) => Promise<void>;
  onAddToMultiCart: (dishId: string) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [maxSpice, setMaxSpice] = useState("");
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [city, setCity] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRest, setSelectedRest] = useState<RestaurantSummary | null>(
    null
  );
  const [menuDishes, setMenuDishes] = useState<DishSummary[]>([]);
  const [menuSearch, setMenuSearch] = useState("");
  const [menuLoading, setMenuLoading] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<{
    dishId: string;
    message: string;
  } | null>(null);
  const [addedNotice, setAddedNotice] = useState<string | null>(null);

  const loadRestaurants = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.searchRestaurants(token, {
        query: query || undefined,
        cuisine: cuisine || undefined,
        open_only: openOnly,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        max_spice: maxSpice !== "" ? Number(maxSpice) : undefined,
        limit: 20,
      });
      setRestaurants(res.restaurants);
      setCity(res.city);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load restaurants."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRestaurants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openMenu = async (rest: RestaurantSummary, onlySafe = safeOnly) => {
    setSelectedRest(rest);
    setMenuSearch("");
    setMenuLoading(true);
    setActionError(null);
    setConflictPrompt(null);
    setAddedNotice(null);
    try {
      const res = await api.getMenu(token, rest.id, onlySafe);
      setMenuDishes(res.dishes);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Failed to load menu."
      );
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (dish: DishSummary) => {
    setActionError(null);
    setConflictPrompt(null);
    setAddedNotice(null);
    try {
      if (multiRestaurantMode) {
        await onAddToMultiCart(dish.id);
        setAddedNotice(`Added ${dish.name} to your Multi-Restaurant Cart.`);
        return;
      }
      await onAddToCart(dish.id);
      setAddedNotice(`Added ${dish.name} to cart.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "RESTAURANT_CONFLICT") {
        setConflictPrompt({ dishId: dish.id, message: err.message });
      } else {
        setActionError(
          err instanceof ApiError ? err.message : "Could not add dish."
        );
      }
    }
  };

  // Dedicated single-restaurant menu page when a restaurant is selected
  if (selectedRest) {
    const visibleDishes = menuDishes.filter((d) =>
      menuSearch.trim()
        ? d.name.toLowerCase().includes(menuSearch.trim().toLowerCase())
        : true
    );

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-2xl border border-orange-200 p-3.5 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex flex-col sm:flex-row sm:items-start gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedRest(null);
                  setConflictPrompt(null);
                  setAddedNotice(null);
                }}
                className="self-start px-3 py-2 rounded-xl border border-slate-200 hover:bg-orange-50 hover:border-orange-300 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4 text-orange-500" />
                Back to Restaurants
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    {selectedRest.name}
                  </h2>
                  {!selectedRest.open_now && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700">
                      Closed
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                    {selectedRest.rating}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedRest.cuisine} · {selectedRest.city} · ETA{" "}
                  {selectedRest.eta_minutes} mins · Hours{" "}
                  {selectedRest.open_hours}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-3 py-1.5 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={multiRestaurantMode}
                  onChange={(e) => onToggleMultiRestaurant(e.target.checked)}
                  className="accent-orange-500"
                />
                <Layers className="w-3.5 h-3.5" />
                Multi-Restaurant Order
              </label>

              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={safeOnly}
                  onChange={(e) => {
                    setSafeOnly(e.target.checked);
                    void openMenu(selectedRest, e.target.checked);
                  }}
                  className="accent-orange-500"
                />
                Safe items only
              </label>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 sm:top-2.5" />
            <input
              type="text"
              value={menuSearch}
              onChange={(e) => setMenuSearch(e.target.value)}
              placeholder={`Search dishes inside ${selectedRest.name}...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-base sm:text-sm"
            />
          </div>

          {addedNotice && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-semibold text-emerald-800">
              {addedNotice}
            </div>
          )}

          {actionError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {actionError}
            </div>
          )}

          {conflictPrompt && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 p-3.5 text-xs text-amber-950 space-y-2.5">
              <p className="font-semibold">{conflictPrompt.message}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    onToggleMultiRestaurant(true);
                    await onAddToMultiCart(conflictPrompt.dishId);
                    setConflictPrompt(null);
                    setAddedNotice(
                      "Switched on Multi-Restaurant Order & added dish alongside your existing restaurant!"
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-bold cursor-pointer"
                >
                  Keep Both (Multi-Restaurant Order)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onAddToCart(conflictPrompt.dishId, true);
                    setConflictPrompt(null);
                    setAddedNotice("Replaced cart with this restaurant.");
                  }}
                  className="px-3 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-900 font-bold cursor-pointer"
                >
                  Replace Existing Cart
                </button>
                <button
                  type="button"
                  onClick={() => setConflictPrompt(null)}
                  className="px-3 py-1.5 text-slate-600 hover:text-slate-900 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {menuLoading ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Loading menu...
            </p>
          ) : visibleDishes.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No dishes matched inside {selectedRest.name}.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleDishes.map((d) => {
                const blocked = d.safe === false || !selectedRest.open_now;
                return (
                  <div
                    key={d.id}
                    className={`rounded-xl border p-3 sm:p-3.5 flex items-start justify-between gap-2 ${
                      blocked
                        ? "bg-slate-50 border-slate-200 opacity-75"
                        : "bg-white border-orange-100"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {d.name}
                      </p>
                      <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-bold text-slate-800">
                          ₹{d.price}
                        </span>
                        <span>·</span>
                        <span className="uppercase">{d.veg_type}</span>
                        {d.jain_friendly && <span>· Jain</span>}
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Flame className="w-3 h-3 text-orange-500" />
                          {d.spice_level}
                        </span>
                      </p>
                      {d.allergens.length > 0 && (
                        <p className="text-[11px] text-slate-400">
                          Allergens: {d.allergens.join(", ")}
                        </p>
                      )}
                      {d.blocked_reason && (
                        <p className="text-[11px] font-semibold text-red-600 flex items-center gap-1 pt-0.5">
                          <Ban className="w-3 h-3 shrink-0" />
                          {d.blocked_reason}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={blocked}
                      onClick={() => void handleAdd(d)}
                      className="shrink-0 px-3 py-2 sm:py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-orange-100 p-3.5 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Restaurants in {city || "Your City"}
            </h2>
            <p className="text-xs text-slate-500">
              Pick a restaurant to view only its menu, or enable multi-restaurant
              ordering to combine dishes from multiple kitchens.
            </p>
          </div>
          <label className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto text-xs font-semibold text-orange-700 bg-orange-50 border border-orange-200 px-3 py-2 sm:py-1.5 rounded-xl cursor-pointer">
            <span className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={multiRestaurantMode}
                onChange={(e) => onToggleMultiRestaurant(e.target.checked)}
                className="accent-orange-500"
              />
              <Layers className="w-3.5 h-3.5 shrink-0" />
              Order from Multiple Restaurants
            </span>
            <span className="font-bold">{multiRestaurantMode ? "ON" : "OFF"}</span>
          </label>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadRestaurants();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
        >
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dish, restaurant, or tag..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-base sm:text-sm"
            />
          </div>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm bg-white"
          >
            <option value="">All Cuisines</option>
            {CUISINES.filter(Boolean).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={50}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max price (₹)"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm"
          />
          <select
            value={maxSpice}
            onChange={(e) => setMaxSpice(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm bg-white"
          >
            <option value="">Any Spice</option>
            <option value="2">Mild (≤ 2)</option>
            <option value="3">Medium (≤ 3)</option>
            <option value="5">All Spice Levels</option>
          </select>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
                className="accent-orange-500"
              />
              Open only
            </label>
            <button
              type="submit"
              className="ml-auto px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold cursor-pointer"
            >
              Filter
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-orange-100 p-8 text-center text-sm text-slate-500">
          Searching restaurants in your city...
        </div>
      ) : restaurants.length === 0 ? (
        <div className="bg-white rounded-2xl border border-orange-100 p-8 text-center text-sm text-slate-500">
          No restaurants matched these filters in {city || "your city"}.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {restaurants.map((r) => (
            <div
              key={r.id}
              className={`rounded-2xl border bg-white p-4 flex flex-col justify-between gap-3 shadow-2xs ${
                !r.open_now
                  ? "border-slate-200 opacity-75"
                  : "border-orange-100 hover:border-orange-300"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-slate-900">{r.name}</h4>
                    <p className="text-xs text-slate-500">
                      {r.cuisine} · {r.city}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!r.open_now && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700">
                        Closed
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                      {r.rating}
                    </span>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-orange-500" />
                    {r.eta_minutes} mins
                  </span>
                  <span>·</span>
                  <span>{r.distance_km} km</span>
                  <span>·</span>
                  <span>{r.matching_dishes_count} safe dishes</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void openMenu(r)}
                className="w-full py-2.5 sm:py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-bold border border-orange-200 transition cursor-pointer"
              >
                Open Menu & Select Items
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
