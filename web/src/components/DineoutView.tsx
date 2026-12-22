import { useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Percent,
  Search,
  Sparkles,
  Users,
  UtensilsCrossed,
  XCircle,
} from "lucide-react";
import { api, ApiError } from "../lib/api.ts";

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
        `Table confirmed at ${res.restaurant.name}! Booking Code: ${res.booking_code} (${res.offer_label})`
      );
      setSelectedVenue(null);
      setNotes("");
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not book table."
      );
    } finally {
      setBookingBusy(false);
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

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div className="rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 text-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-orange-100">
            <UtensilsCrossed className="w-4 h-4" />
            Twiggy Dineout
          </div>
          <h2 className="text-xl font-bold mt-0.5">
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

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadData();
        }}
        className="bg-white rounded-2xl border border-orange-100 p-4 flex flex-wrap gap-2.5"
      >
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Dineout restaurants or dishes..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm"
          />
        </div>
        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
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
          className="bg-white rounded-2xl border-2 border-orange-300 p-5 shadow-md space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">
                {selectedVenue.offer_label}
              </span>
              <h3 className="text-lg font-bold text-slate-900 mt-1">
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
              className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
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
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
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
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Time Slot
              </label>
              <select
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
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
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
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

      {bookings.length > 0 && (
        <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-orange-500" />
            Your Dineout Table Reservations
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {bookings.map((b) => (
              <div
                key={b.id}
                className="rounded-xl border border-slate-200 p-3 flex items-start justify-between gap-2 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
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
                      {b.status}
                    </span>
                  </div>
                  <p className="font-bold text-sm text-slate-900">
                    {b.restaurant.name}
                  </p>
                  <p className="text-slate-600">
                    {b.booking_date} at {b.time_slot} · {b.party_size} guests
                  </p>
                  <p className="text-orange-700 font-semibold">
                    {b.offer_label}
                  </p>
                  <p className="text-slate-500">{b.dietary_notes}</p>
                </div>
                {b.status === "CONFIRMED" && (
                  <button
                    type="button"
                    onClick={() => void handleCancelBooking(b.id)}
                    className="px-2.5 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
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
                className="w-full py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                Book Table
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
