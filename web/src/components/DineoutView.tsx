import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Minus,
  Percent,
  Plus,
  Search,
  Sparkles,
  Users,
  Utensils,
  UtensilsCrossed,
  XCircle,
} from "lucide-react";
import { api, ApiError } from "../lib/api.ts";
import type { DishSummary } from "../types.ts";

interface DineoutVenue {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: number;
  open_hours: string;
  is_open: boolean;
  open_now: boolean;
  distance_km: number;
  safe_dishes_count: number;
  discount_pct: number;
  offer_label: string;
  available_slots: string[];
}

interface PreorderLineItem {
  dish_id: string;
  dish_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

interface DineoutBooking {
  id: string;
  booking_code: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  party_size: number;
  booking_date: string;
  time_slot: string;
  offer_label: string;
  dietary_notes: string;
  preorder_items?: PreorderLineItem[];
  preorder_total?: number;
  status: string;
  created_at: string;
}

export function DineoutView({ token }: { token: string }) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [venues, setVenues] = useState<DineoutVenue[]>([]);
  const [bookings, setBookings] = useState<DineoutBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedVenue, setSelectedVenue] = useState<DineoutVenue | null>(null);
  const [partySize, setPartySize] = useState(2);
  const [bookingDate, setBookingDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [timeSlot, setTimeSlot] = useState("20:00");
  const [notes, setNotes] = useState("");
  const [bookingBusy, setBookingBusy] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [dineoutTab, setDineoutTab] = useState<
    "browse" | "reserved" | "cancelled"
  >("browse");

  const [preorderBooking, setPreorderBooking] = useState<DineoutBooking | null>(
    null
  );
  const [preorderMenu, setPreorderMenu] = useState<DishSummary[]>([]);
  const [preorderSearch, setPreorderSearch] = useState("");
  const [preorderSafeOnly, setPreorderSafeOnly] = useState(false);
  const [preorderQty, setPreorderQty] = useState<Record<string, number>>({});
  const [preorderLoading, setPreorderLoading] = useState(false);
  const [preorderSaving, setPreorderSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [vRes, bRes] = await Promise.all([
        api.listDineoutVenues(token, {
          query: query || undefined,
          cuisine: cuisine || undefined,
          open_only: true,
        }),
        api.listDineoutBookings(token),
      ]);
      setVenues(vRes.venues as unknown as DineoutVenue[]);
      setBookings(bRes.bookings as unknown as DineoutBooking[]);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load Dineout."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVenue) return;
    setBookingBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = (await api.createDineoutBooking(token, {
        restaurant_id: selectedVenue.id,
        party_size: partySize,
        booking_date: bookingDate,
        time_slot: timeSlot,
        dietary_notes: notes.trim() || undefined,
      })) as unknown as DineoutBooking;
      setSuccessMsg(
        `Table confirmed at ${res.restaurant.name}! Booking Code: ${res.booking_code} (${res.offer_label}). You can pre-order food below so it arrives when you reach your table!`
      );
      setSelectedVenue(null);
      setNotes("");
      await loadData();
      await openPreorderPicker(res);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not book table."
      );
    } finally {
      setBookingBusy(false);
    }
  };

  const openPreorderPicker = async (booking: DineoutBooking) => {
    setPreorderBooking(booking);
    setPreorderSearch("");
    setPreorderLoading(true);
    setError(null);
    const initialMap: Record<string, number> = {};
    for (const item of booking.preorder_items ?? []) {
      initialMap[item.dish_id] = item.quantity;
    }
    setPreorderQty(initialMap);
    try {
      const res = await api.getMenu(token, booking.restaurant.id, false);
      setPreorderMenu(res.dishes);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load table menu."
      );
    } finally {
      setPreorderLoading(false);
    }
  };

  const handleSavePreorder = async () => {
    if (!preorderBooking) return;
    const items = Object.entries(preorderQty)
      .filter(([, q]) => q > 0)
      .map(([dish_id, quantity]) => ({ dish_id, quantity }));
    if (items.length === 0) {
      setError("Select at least one safe dish to pre-order.");
      return;
    }
    setPreorderSaving(true);
    setError(null);
    try {
      const updated = (await api.preorderDineoutFood(
        token,
        preorderBooking.id,
        items
      )) as unknown as DineoutBooking;
      setSuccessMsg(
        `Pre-order saved for ${updated.booking_code}! ₹${updated.preorder_total} of food will be served when you arrive at ${updated.time_slot}.`
      );
      setPreorderBooking(null);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save pre-order."
      );
    } finally {
      setPreorderSaving(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    setError(null);
    try {
      await api.cancelDineoutBooking(token, bookingId);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not cancel booking."
      );
    }
  };

  // Dedicated full-page Table Pre-Order view (other restaurants are hidden)
  if (preorderBooking) {
    const filteredPreorderMenu = preorderMenu.filter((d) => {
      if (preorderSafeOnly && d.safe === false) return false;
      if (
        preorderSearch.trim() &&
        !d.name.toLowerCase().includes(preorderSearch.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
    const selectedTotal = preorderMenu.reduce(
      (sum, d) => sum + d.price * (preorderQty[d.id] ?? 0),
      0
    );
    const selectedCount = Object.values(preorderQty).reduce((s, q) => s + q, 0);

    return (
      <div className="space-y-4 max-w-5xl mx-auto">
        <div className="rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 text-white p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <button
              type="button"
              onClick={() => {
                setPreorderBooking(null);
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-white/20 hover:bg-white/30 px-3 py-1.5 rounded-xl cursor-pointer mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Dineout
            </button>
            <h2 className="text-lg sm:text-xl font-bold break-words">
              Pre-Order Food · {preorderBooking.restaurant.name}
            </h2>
            <p className="text-xs text-orange-50">
              Booking <span className="font-mono font-bold">{preorderBooking.booking_code}</span>{" "}
              · {preorderBooking.booking_date} at {preorderBooking.time_slot} ·{" "}
              {preorderBooking.party_size} guests · {preorderBooking.offer_label}
            </p>
          </div>
          <div className="rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold">
            Kitchen prepares your order for {preorderBooking.time_slot}
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="bg-white rounded-2xl border border-orange-200 p-3.5 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 sm:top-2.5" />
              <input
                type="text"
                value={preorderSearch}
                onChange={(e) => setPreorderSearch(e.target.value)}
                placeholder={`Search ${preorderBooking.restaurant.name} menu...`}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-base sm:text-sm"
              />
            </div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={preorderSafeOnly}
                onChange={(e) => setPreorderSafeOnly(e.target.checked)}
                className="accent-orange-500"
              />
              Safe dishes only
            </label>
          </div>

          {preorderLoading ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Loading menu for {preorderBooking.restaurant.name}...
            </p>
          ) : filteredPreorderMenu.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No dishes matched your filter at {preorderBooking.restaurant.name}.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredPreorderMenu.map((d) => {
                const blocked = d.safe === false;
                const qty = preorderQty[d.id] ?? 0;
                return (
                  <div
                    key={d.id}
                    className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 ${
                      blocked
                        ? "bg-slate-50 border-slate-200 opacity-70"
                        : "bg-white border-orange-100"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {d.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        ₹{d.price} · {d.veg_type.toUpperCase()}
                        {d.jain_friendly ? " · Jain" : ""}
                      </p>
                      {d.allergens.length > 0 && (
                        <p className="text-[11px] text-slate-400">
                          Allergens: {d.allergens.join(", ")}
                        </p>
                      )}
                      {d.blocked_reason && (
                        <p className="text-[11px] text-red-600 font-semibold flex items-center gap-1 mt-0.5">
                          <Ban className="w-3 h-3 shrink-0" />
                          {d.blocked_reason}
                        </p>
                      )}
                    </div>
                    {!blocked && (
                      <div className="flex items-center border border-orange-200 rounded-lg overflow-hidden shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setPreorderQty((prev) => ({
                              ...prev,
                              [d.id]: Math.max(0, (prev[d.id] ?? 0) - 1),
                            }))
                          }
                          className="p-1.5 hover:bg-orange-50 text-orange-700 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2.5 text-xs font-bold">{qty}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPreorderQty((prev) => ({
                              ...prev,
                              [d.id]: (prev[d.id] ?? 0) + 1,
                            }))
                          }
                          className="p-1.5 hover:bg-orange-50 text-orange-700 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div className="text-sm font-bold text-slate-900">
              {selectedCount} dish{selectedCount === 1 ? "" : "es"} selected · Total:{" "}
              <span className="text-orange-600">₹{selectedTotal}</span>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                onClick={() => setPreorderBooking(null)}
                className="px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer text-center"
              >
                Skip for Now
              </button>
              <button
                type="button"
                disabled={preorderSaving}
                onClick={() => void handleSavePreorder()}
                className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Utensils className="w-3.5 h-3.5" />
                {preorderSaving
                  ? "Saving Pre-Order..."
                  : `Confirm Pre-Order for ${preorderBooking.time_slot}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const confirmedBookings = bookings.filter((b) => b.status === "CONFIRMED");
  const cancelledBookings = bookings.filter((b) => b.status === "CANCELLED");

  const renderBookingCard = (b: DineoutBooking) => (
    <div
      key={b.id}
      className="rounded-xl border border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 text-xs bg-white"
    >
      <div className="space-y-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono font-bold text-orange-600">
            {b.booking_code}
          </span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              b.status === "CANCELLED"
                ? "bg-red-100 text-red-700"
                : "bg-emerald-100 text-emerald-700"
            }`}
          >
            {b.status === "CONFIRMED" ? "RESERVED" : b.status}
          </span>
        </div>
        <p className="font-bold text-sm text-slate-900">{b.restaurant.name}</p>
        <p className="text-slate-600">
          {b.booking_date} at {b.time_slot} · {b.party_size} guests
        </p>
        <p className="text-orange-700 font-semibold">{b.offer_label}</p>
        {b.dietary_notes && <p className="text-slate-500 break-words">{b.dietary_notes}</p>}
        {b.preorder_items && b.preorder_items.length > 0 && (
          <div className="mt-1.5 rounded-lg bg-orange-50 border border-orange-100 p-2 text-[11px] text-orange-900">
            <p className="font-bold">
              Pre-Ordered for {b.time_slot} (₹{b.preorder_total}):
            </p>
            <p>
              {b.preorder_items
                .map((i) => `${i.quantity}× ${i.dish_name}`)
                .join(", ")}
            </p>
          </div>
        )}
      </div>
      {b.status === "CONFIRMED" && (
        <div className="flex flex-row sm:flex-col gap-2 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => void openPreorderPicker(b)}
            className="flex-1 sm:flex-initial px-3 py-2 sm:py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Utensils className="w-3 h-3" />
            {b.preorder_items && b.preorder_items.length > 0
              ? "Edit Pre-Order"
              : "Pre-Order Food"}
          </button>
          <button
            type="button"
            onClick={() => void handleCancelBooking(b.id)}
            className="flex-1 sm:flex-initial px-3 py-2 sm:py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            <XCircle className="w-3.5 h-3.5" />
            Cancel
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4 sm:space-y-5 max-w-5xl mx-auto">
      <div className="rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 text-white p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-100">
            <UtensilsCrossed className="w-4 h-4" />
            Twiggy Dineout
          </div>
          <h2 className="text-lg sm:text-xl font-bold mt-0.5">
            Book Safe Tables & Exclusive Dining Deals
          </h2>
          <p className="text-xs text-orange-50 mt-1">
            Every restaurant shows verified safe dish counts for your diet &
            allergies, and automatically shares your dietary profile with the
            kitchen.
          </p>
        </div>
        <div className="rounded-xl bg-white/15 backdrop-blur-xs px-3.5 py-2 text-xs font-semibold">
          Up to 25% Off Pre-Booked Tables
        </div>
      </div>

      {successMsg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2 bg-white rounded-2xl border border-orange-100 p-1.5 sm:p-2 shadow-2xs">
        <button
          type="button"
          onClick={() => setDineoutTab("browse")}
          className={`px-2 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition cursor-pointer text-center ${
            dineoutTab === "browse"
              ? "bg-orange-500 text-white shadow-xs"
              : "text-slate-600 hover:bg-orange-50"
          }`}
        >
          Browse ({venues.length})
        </button>
        <button
          type="button"
          onClick={() => setDineoutTab("reserved")}
          className={`px-2 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition cursor-pointer text-center ${
            dineoutTab === "reserved"
              ? "bg-orange-500 text-white shadow-xs"
              : "text-slate-600 hover:bg-orange-50"
          }`}
        >
          Reserved ({confirmedBookings.length})
        </button>
        <button
          type="button"
          onClick={() => setDineoutTab("cancelled")}
          className={`px-2 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition cursor-pointer text-center ${
            dineoutTab === "cancelled"
              ? "bg-orange-500 text-white shadow-xs"
              : "text-slate-600 hover:bg-orange-50"
          }`}
        >
          Cancelled ({cancelledBookings.length})
        </button>
      </div>

      {dineoutTab === "reserved" ? (
        <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-orange-500" />
              Reserved Tables ({confirmedBookings.length})
            </h3>
            <button
              type="button"
              onClick={() => setDineoutTab("browse")}
              className="text-xs font-semibold text-orange-600 hover:underline cursor-pointer"
            >
              + Book Another Table
            </button>
          </div>
          {confirmedBookings.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No active table reservations yet. Browse Dineout venues to reserve
              a table.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {confirmedBookings.map(renderBookingCard)}
            </div>
          )}
        </div>
      ) : dineoutTab === "cancelled" ? (
        <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <XCircle className="w-4 h-4 text-red-500" />
            Cancelled Tables ({cancelledBookings.length})
          </h3>
          {cancelledBookings.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              You have no cancelled table reservations.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {cancelledBookings.map(renderBookingCard)}
            </div>
          )}
        </div>
      ) : (
        <>
          <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadData();
        }}
        className="bg-white rounded-2xl border border-orange-100 p-3.5 sm:p-4 flex flex-col sm:flex-row gap-2.5"
      >
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 sm:top-2.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Dineout restaurants or dishes..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-base sm:text-sm"
          />
        </div>
        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="w-full sm:w-auto rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm bg-white"
        >
          <option value="">All Cuisines</option>
          {[
            "South Indian",
            "North Indian",
            "Chinese",
            "Biryani",
            "Street Food",
            "Desserts",
            "Healthy",
            "Seafood",
          ].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold cursor-pointer"
        >
          Find Tables
        </button>
      </form>

      {selectedVenue && (
        <form
          onSubmit={handleBook}
          className="bg-white rounded-2xl border-2 border-orange-300 p-4 sm:p-5 shadow-md space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">
                {selectedVenue.offer_label}
              </span>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-1">
                Reserve Table at {selectedVenue.name}
              </h3>
              <p className="text-xs text-slate-500">
                {selectedVenue.cuisine} · {selectedVenue.city} ·{" "}
                {selectedVenue.safe_dishes_count} diet/allergen-safe dishes
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedVenue(null)}
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Guests
              </label>
              <select
                value={partySize}
                onChange={(e) => setPartySize(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm bg-white"
              >
                {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "Guest" : "Guests"}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Date
              </label>
              <input
                type="date"
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Time Slot
              </label>
              <select
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm bg-white"
              >
                {selectedVenue.available_slots.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Extra Seating / Kitchen Note (optional — diet & allergies added automatically)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Window table, birthday dessert"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={bookingBusy}
            className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
          >
            {bookingBusy
              ? "Confirming Table..."
              : `Confirm Table Reservation (${selectedVenue.discount_pct}% Off)`}
          </button>
        </form>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-orange-100 p-8 text-center text-sm text-slate-500">
          Finding Dineout tables in your city...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {venues.map((v) => (
            <div
              key={v.id}
              className="rounded-2xl border border-orange-100 bg-white p-4 flex flex-col justify-between gap-3 shadow-2xs hover:border-orange-300 transition"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 text-[11px] font-bold">
                    <Percent className="w-3 h-3" />
                    {v.discount_pct}% OFF
                  </span>
                  <span className="text-xs font-bold text-amber-700">
                    ★ {v.rating}
                  </span>
                </div>
                <h4 className="font-bold text-slate-900">{v.name}</h4>
                <p className="text-xs text-slate-500">
                  {v.cuisine} · {v.city}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 pt-1">
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-orange-500" />
                    {v.distance_km} km
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-orange-500" />
                    {v.open_hours}
                  </span>
                  <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                    <Sparkles className="w-3 h-3" />
                    {v.safe_dishes_count} safe dishes
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSelectedVenue(v);
                  setTimeSlot(v.available_slots[0] || "20:00");
                  setSuccessMsg(null);
                }}
                className="w-full py-2.5 sm:py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                Book Table
              </button>
            </div>
          ))}
        </div>
      )}
        </>
      )}
    </div>
  );
}
