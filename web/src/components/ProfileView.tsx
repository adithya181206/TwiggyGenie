import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  MapPin,
  Plug,
  Plus,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { api, ApiError } from "../lib/api.ts";
import type { DietType, SupportedCity, UserContext } from "../types.ts";
import { ConnectMcpView } from "./ConnectMcpView.tsx";

const CITIES: SupportedCity[] = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
];

const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
];

export function ProfileView({
  token,
  user,
  onUpdated,
  onBack,
}: {
  token: string;
  user: UserContext;
  onUpdated: (u: UserContext) => void;
  onBack?: () => void;
}) {
  const [name, setName] = useState(user.user.name);
  const [email, setEmail] = useState(
    user.user.email.endsWith(".twiggy.local") ? "" : user.user.email
  );
  const [diet, setDiet] = useState<DietType>(user.profile.diet);
  const [allergens, setAllergens] = useState<string[]>(user.profile.allergens);
  const [customAllergen, setCustomAllergen] = useState("");
  const [budget, setBudget] = useState(
    user.profile.defaultBudget ? String(user.profile.defaultBudget) : ""
  );

  const [newLabel, setNewLabel] = useState("Home");
  const [newCity, setNewCity] = useState<SupportedCity>(user.defaultAddress.city);
  const [newAddressLine, setNewAddressLine] = useState("");

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showMcpDetails, setShowMcpDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  const handleAddCustomAllergen = () => {
    const val = customAllergen.trim();
    if (!val) return;
    if (!allergens.includes(val)) {
      setAllergens((prev) => [...prev, val]);
    }
    setCustomAllergen("");
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await api.updateProfile(token, {
        name: name.trim() || user.user.name,
        ...(email.trim() ? { email: email.trim() } : {}),
        diet,
        allergens,
        defaultBudget:
          budget.trim() && Number(budget) > 0 ? Number(budget) : null,
      });
      setAllergens(updated.profile.allergens);
      onUpdated(updated);
      setSavedMsg("Profile details, diet, and allergen guardrails saved.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save profile."
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAddressLine.trim()) {
      setError("Enter a full delivery address.");
      return;
    }
    setSavingAddress(true);
    setError(null);
    setSavedMsg(null);
    try {
      const updated = await api.updateAddress(token, {
        label: newLabel.trim() || "Home",
        city: newCity,
        addressLine: newAddressLine.trim(),
      });
      onUpdated(updated);
      setNewAddressLine("");
      setSavedMsg(`Saved new default address in ${newCity}.`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save address."
      );
    } finally {
      setSavingAddress(false);
    }
  };

  const handleSetDefaultAddress = async (addressId: string) => {
    setSavingAddress(true);
    setError(null);
    try {
      const updated = await api.setDefaultAddress(token, addressId);
      onUpdated(updated);
      setSavedMsg("Updated default delivery address.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to switch address."
      );
    } finally {
      setSavingAddress(false);
    }
  };

  const handleDeleteAddress = async (addressId: string) => {
    setSavingAddress(true);
    setError(null);
    try {
      const updated = await api.deleteAddress(token, addressId);
      onUpdated(updated);
      setSavedMsg("Address removed.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not delete address."
      );
    } finally {
      setSavingAddress(false);
    }
  };

  const savedAddresses = user.addresses ?? [
    { ...user.defaultAddress, isDefault: true },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 text-white p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <UserIcon className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold">
              Your Profile, Allergies & Addresses
            </h2>
            <p className="text-xs text-orange-50 mt-0.5">
              Complete your personal details here. Genie & MCP tools strictly
              enforce your diet, allergens, and delivery address on every order.
            </p>
          </div>
        </div>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
          >
            Back to Chat
          </button>
        )}
      </div>

      {savedMsg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleSaveProfile}
          className="bg-white rounded-2xl border border-orange-100 p-4 sm:p-5 shadow-2xs space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <ShieldCheck className="w-5 h-5 text-orange-500 shrink-0" />
            <h3 className="text-base font-bold text-slate-900">
              Personal Details & Dietary Shield
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter a name"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email (optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Dietary Preference
              </label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm bg-white"
              >
                <option value="veg">Veg (Pure Vegetarian)</option>
                <option value="jain">Jain (No Onion/Garlic/Root Veg)</option>
                <option value="eggetarian">Eggetarian (Veg + Egg)</option>
                <option value="nonveg">Non-Veg (All)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Default Soft Budget (₹)
              </label>
              <input
                type="number"
                min={50}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                placeholder="No soft limit"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Allergies & Blocked Ingredients
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer transition ${
                      active
                        ? "bg-orange-500 text-white border-orange-500"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:border-orange-300"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={customAllergen}
                onChange={(e) => setCustomAllergen(e.target.value)}
                placeholder="Add synonym (e.g. cashew, milk, prawn, wheat)"
                className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 py-1.5 text-base sm:text-xs"
              />
              <button
                type="button"
                onClick={handleAddCustomAllergen}
                className="px-3 py-1.5 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 text-xs font-semibold cursor-pointer shrink-0"
              >
                Add
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
          >
            {savingProfile ? "Saving Profile..." : "Save Personal Details & Allergies"}
          </button>
        </form>

        <div className="bg-white rounded-2xl border border-orange-100 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <MapPin className="w-5 h-5 text-orange-500 shrink-0" />
            <h3 className="text-base font-bold text-slate-900">
              Delivery Addresses ({savedAddresses.length})
            </h3>
          </div>

          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {savedAddresses.map((addr) => (
              <div
                key={addr.id}
                className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs ${
                  addr.isDefault
                    ? "border-orange-300 bg-orange-50/60"
                    : "border-slate-200 bg-white"
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">
                      {addr.label}
                    </span>
                    <span className="text-slate-500">· {addr.city}</span>
                    {addr.isDefault && (
                      <span className="px-2 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-bold">
                        Default
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600 break-words">
                    {addr.addressLine}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!addr.isDefault && (
                    <button
                      type="button"
                      disabled={savingAddress}
                      onClick={() => void handleSetDefaultAddress(addr.id)}
                      className="px-2.5 py-1 rounded-lg border border-orange-200 bg-white text-orange-700 hover:bg-orange-50 font-semibold cursor-pointer"
                    >
                      Set Default
                    </button>
                  )}
                  {savedAddresses.length > 1 && (
                    <button
                      type="button"
                      disabled={savingAddress}
                      onClick={() => void handleDeleteAddress(addr.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      title="Delete address"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddAddress}
            className="pt-3 border-t border-slate-100 space-y-3"
          >
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Add New Delivery Address
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Label
                </label>
                <input
                  type="text"
                  required
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Home, Work, Hostel"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  City
                </label>
                <select
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value as SupportedCity)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-xs bg-white"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Complete Street Address / Landmark
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={newAddressLine}
                onChange={(e) => setNewAddressLine(e.target.value)}
                placeholder="Flat 402, Indiranagar 100ft Rd..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingAddress}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {savingAddress ? "Saving Address..." : "Add & Set as Default Address"}
            </button>
          </form>
        </div>
      </div>

      {/* About & Optional Developer MCP Section (hidden unless expanded) */}
      <div className="bg-white rounded-2xl border border-orange-100 p-4 sm:p-5 shadow-2xs space-y-3">
        <button
          type="button"
          onClick={() => {
            setShowAbout((v) => !v);
            if (showAbout) setShowMcpDetails(false);
          }}
          className="w-full flex items-center justify-between text-left cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
              <Info className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                About Twiggy Genie
              </h3>
              <p className="text-xs text-slate-500">
                App details, safety engine & optional external assistant connection
              </p>
            </div>
          </div>
          {showAbout ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {showAbout && (
          <div className="pt-3 border-t border-slate-100 space-y-3 text-xs text-slate-600">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-xl bg-orange-50/50 border border-orange-100 p-3">
                <p className="font-bold text-slate-900">6 Cities · 120 Kitchens</p>
                <p className="mt-0.5 text-slate-500">
                  Bengaluru, Mumbai, Delhi, Hyderabad, Chennai & Pune with real-time ETAs.
                </p>
              </div>
              <div className="rounded-xl bg-orange-50/50 border border-orange-100 p-3">
                <p className="font-bold text-slate-900">Allergen & Diet Shield</p>
                <p className="mt-0.5 text-slate-500">
                  Server-enforced dietary filters, allergen checks & ₹2,000 dual confirmation.
                </p>
              </div>
              <div className="rounded-xl bg-orange-50/50 border border-orange-100 p-3">
                <p className="font-bold text-slate-900">Dineout & Smart Circle</p>
                <p className="mt-0.5 text-slate-500">
                  Table reservations with pre-ordering & QR group ordering with split billing.
                </p>
              </div>
            </div>

            <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                Need to connect Claude Desktop, Cursor, or MCP Inspector?
              </span>
              <button
                type="button"
                onClick={() => setShowMcpDetails((v) => !v)}
                className="px-3 py-1.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plug className="w-3.5 h-3.5" />
                {showMcpDetails ? "Hide MCP Connection" : "Developer / Remote MCP"}
              </button>
            </div>

            {showMcpDetails && (
              <div className="pt-2">
                <ConnectMcpView token={token} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
