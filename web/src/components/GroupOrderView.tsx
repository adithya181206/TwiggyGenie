import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  CheckCircle2,
  Copy,
  Link2,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Users,
} from "lucide-react";
import { api, ApiError } from "../lib/api.ts";
import type { DietType } from "../types.ts";

export interface GroupParticipantState {
  id: string;
  display_name: string;
  diet: string;
  allergens: string[];
  share_total?: number;
  paid?: boolean;
  paid_at?: string | null;
  payment_method?: string | null;
}

export interface GroupState {
  id: string;
  share_code: string;
  title: string;
  billing_mode?: "HOST_PAYS" | "SPLIT_INDIVIDUAL";
  status: string;
  order_id: string | null;
  city: string;
  owner_user_id: string;
  restaurant: { id: string; name: string; city: string; cuisine: string } | null;
  effective_diet: string;
  blocked_allergens: string[];
  participants: GroupParticipantState[];
  items: Array<{
    id: string;
    dish_id: string;
    dish_name: string;
    participant_id: string;
    participant_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    safe: boolean;
    blocked_reason: string | null;
  }>;
  total: number;
  needs_extra_approval: boolean;
  warnings: string[];
}

const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
];

export function GroupOrderView({
  token,
  userId,
  initialShareCode,
  onProceedToCheckout,
  onProceedShareCheckout,
}: {
  token: string | null;
  userId: string | null;
  initialShareCode?: string | null;
  onProceedToCheckout?: (group: GroupState) => void;
  onProceedShareCheckout?: (
    group: GroupState,
    participant: GroupParticipantState
  ) => void;
}) {
  const [title, setTitle] = useState("Team Smart Circle");
  const [createBillingMode, setCreateBillingMode] = useState<
    "HOST_PAYS" | "SPLIT_INDIVIDUAL"
  >("SPLIT_INDIVIDUAL");
  const [createRestaurantId, setCreateRestaurantId] = useState("");
  const [cityRestaurants, setCityRestaurants] = useState<
    Array<{ id: string; name: string; cuisine: string; rating: number }>
  >([]);
  const [groupRestaurants, setGroupRestaurants] = useState<
    Array<{
      id: string;
      name: string;
      cuisine: string;
      rating: number;
      safe_dishes_count: number;
    }>
  >([]);
  const [restQuery, setRestQuery] = useState("");
  const [pickingRestaurant, setPickingRestaurant] = useState(false);
  const [shareInput, setShareInput] = useState(initialShareCode || "");
  const [group, setGroup] = useState<GroupState | null>(null);
  const [myGroups, setMyGroups] = useState<Array<Record<string, unknown>>>([]);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [joinName, setJoinName] = useState("");
  const [joinDiet, setJoinDiet] = useState<DietType>("veg");
  const [joinAllergens, setJoinAllergens] = useState<string[]>([]);
  const [dishQuery, setDishQuery] = useState("");
  const [dishes, setDishes] = useState<
    Array<{
      id: string;
      name: string;
      restaurant_name: string;
      price: number;
      veg_type: string;
      allergens: string[];
    }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  const loadGroup = async (code: string, quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const g = (await api.getGroup(code)) as unknown as GroupState;
      setGroup(g);
      const savedPid = localStorage.getItem(`twiggy_group_pid_${g.share_code}`);
      if (savedPid && g.participants.some((p) => p.id === savedPid)) {
        setParticipantId(savedPid);
      } else if (userId && g.owner_user_id === userId && g.participants[0]) {
        setParticipantId(g.participants[0].id);
      } else {
        setParticipantId(null);
      }
      const [dRes, rRes] = await Promise.all([
        api.searchGroupDishes(g.share_code, dishQuery),
        api.listGroupRestaurants(g.share_code, restQuery),
      ]);
      setDishes(dRes.dishes);
      setGroupRestaurants(rRes.restaurants);
      if (!g.restaurant) {
        setPickingRestaurant(true);
      } else if (!quiet) {
        setPickingRestaurant(false);
      }
    } catch (err) {
      if (!quiet) {
        setError(
          err instanceof ApiError ? err.message : "Failed to load Smart Circle."
        );
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    if (initialShareCode) {
      void loadGroup(initialShareCode);
    } else if (token) {
      void api
        .listGroups(token)
        .then((r) => setMyGroups(r.groups))
        .catch(() => {});
      void api
        .searchRestaurants(token, { open_only: true, limit: 25 })
        .then((r) =>
          setCityRestaurants(
            r.restaurants.map((x) => ({
              id: x.id,
              name: x.name,
              cuisine: x.cuisine,
              rating: x.rating,
            }))
          )
        )
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialShareCode, token]);

  // Live auto-refresh every 5s while Smart Circle is OPEN
  useEffect(() => {
    if (!group || group.status !== "OPEN") return;
    const id = setInterval(() => {
      void loadGroup(group.share_code, true);
    }, 5000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group?.share_code, group?.status, dishQuery]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const g = (await api.createGroup(
        token,
        title,
        createBillingMode,
        createRestaurantId || undefined
      )) as unknown as GroupState;
      setGroup(g);
      setParticipantId(g.participants[0]?.id ?? null);
      const [dRes, rRes] = await Promise.all([
        api.searchGroupDishes(g.share_code),
        api.listGroupRestaurants(g.share_code),
      ]);
      setDishes(dRes.dishes);
      setGroupRestaurants(rRes.restaurants);
      setPickingRestaurant(!g.restaurant);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not create Smart Circle."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!group) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.joinGroup(group.share_code, {
        display_name: joinName,
        diet: joinDiet,
        allergens: joinAllergens,
      });
      localStorage.setItem(
        `twiggy_group_pid_${group.share_code}`,
        res.participant_id
      );
      setParticipantId(res.participant_id);
      setGroup(res.group as unknown as GroupState);
      const dRes = await api.searchGroupDishes(group.share_code, dishQuery);
      setDishes(dRes.dishes);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not join Smart Circle."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSetItemQty = async (
    targetParticipantId: string,
    dishId: string,
    quantity: number
  ) => {
    if (!group) return;
    setError(null);
    try {
      const updated = (await api.addGroupItem(group.share_code, {
        participant_id: targetParticipantId,
        dish_id: dishId,
        quantity: Math.max(0, quantity),
      })) as unknown as GroupState;
      setGroup(updated);
      const dRes = await api.searchGroupDishes(group.share_code, dishQuery);
      setDishes(dRes.dishes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Cannot update dish.");
    }
  };

  const handleSelectRestaurant = async (restId: string | null) => {
    if (!group) return;
    setError(null);
    try {
      const updated = (await api.setGroupRestaurant(
        group.share_code,
        restId,
        false
      )) as unknown as GroupState;
      setGroup(updated);
      setPickingRestaurant(!updated.restaurant);
      const dRes = await api.searchGroupDishes(group.share_code, dishQuery);
      setDishes(dRes.dishes);
    } catch (err) {
      if (err instanceof ApiError && err.code === "RESTAURANT_CONFLICT") {
        if (
          window.confirm(
            "Your Smart Circle cart already has dishes from the current restaurant. Switch restaurant and clear current items?"
          )
        ) {
          const forced = (await api.setGroupRestaurant(
            group.share_code,
            restId,
            true
          )) as unknown as GroupState;
          setGroup(forced);
          setPickingRestaurant(!forced.restaurant);
          const dRes = await api.searchGroupDishes(group.share_code, dishQuery);
          setDishes(dRes.dishes);
        }
      } else {
        setError(
          err instanceof ApiError ? err.message : "Could not select restaurant."
        );
      }
    }
  };

  const shareUrl = group
    ? `${window.location.origin}/group/${group.share_code}`
    : "";

  useEffect(() => {
    if (!shareUrl) {
      setQrDataUrl("");
      return;
    }
    void QRCode.toDataURL(shareUrl, {
      width: 200,
      margin: 1,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [shareUrl]);

  // Compute per-member split for Smart Circle summary
  const memberTotals = new Map<string, number>();
  if (group) {
    for (const item of group.items) {
      memberTotals.set(
        item.participant_name,
        (memberTotals.get(item.participant_name) ?? 0) + item.line_total
      );
    }
  }

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      <div className="rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 text-white p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-100">
            <Sparkles className="w-4 h-4" />
            Twiggy Smart Circle
          </div>
          <h2 className="text-lg sm:text-xl font-bold mt-0.5">
            Group Ordering with Shared Allergy & Diet Shield
          </h2>
          <p className="text-xs text-orange-50 mt-0.5">
            Invite friends via share link, track per-person splits live, and
            let the host confirm & pay together.
          </p>
        </div>
      </div>

      {!group && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {token && (
            <form
              onSubmit={handleCreate}
              className="bg-white rounded-2xl border border-orange-100 p-4 sm:p-5 space-y-3 shadow-2xs"
            >
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-orange-500" />
                <h3 className="font-bold text-slate-900">
                  Start a Smart Circle
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                Share a link with friends. Every dish is automatically checked
                against the strictest diet and all allergies in your Circle.
              </p>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm"
                placeholder="Team Smart Circle"
              />
              {cityRestaurants.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Favourite Restaurant (optional — or pick inside Circle)
                  </label>
                  <select
                    value={createRestaurantId}
                    onChange={(e) => setCreateRestaurantId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-xs bg-white"
                  >
                    <option value="">Choose later inside Smart Circle</option>
                    {cityRestaurants.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.cuisine} · ★ {r.rating})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <p className="text-[11px] font-semibold text-slate-600 mb-1.5">
                  Payment Mode
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCreateBillingMode("SPLIT_INDIVIDUAL")}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                      createBillingMode === "SPLIT_INDIVIDUAL"
                        ? "bg-orange-500 text-white border-orange-500"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    Pay Individually
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateBillingMode("HOST_PAYS")}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                      createBillingMode === "HOST_PAYS"
                        ? "bg-orange-500 text-white border-orange-500"
                        : "bg-slate-50 text-slate-700 border-slate-200"
                    }`}
                  >
                    Host Pays Full Bill
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold cursor-pointer"
              >
                Create Smart Circle Link & QR
              </button>
            </form>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (shareInput.trim()) void loadGroup(shareInput.trim());
            }}
            className="bg-white rounded-2xl border border-orange-100 p-4 sm:p-5 space-y-3 shadow-2xs"
          >
            <div className="flex items-center gap-2">
              <Link2 className="w-5 h-5 text-orange-500" />
              <h3 className="font-bold text-slate-900">
                Join Circle by Share Code
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Enter a Smart Circle share code (or open a `/group/CODE` link
              directly in an incognito window).
            </p>
            <input
              type="text"
              value={shareInput}
              onChange={(e) => setShareInput(e.target.value)}
              placeholder="e.g. A1B2C3D4"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm uppercase"
            />
            <button
              type="submit"
              disabled={loading || !shareInput.trim()}
              className="w-full py-2.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-700 text-sm font-semibold cursor-pointer"
            >
              Open Smart Circle
            </button>
          </form>
        </div>
      )}

      {!group && myGroups.length > 0 && (
        <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-2">
          <h4 className="text-sm font-bold text-slate-900">
            Your Recent Smart Circles
          </h4>
          <div className="space-y-1.5">
            {myGroups.map((g) => (
              <button
                key={String(g.id)}
                type="button"
                onClick={() => void loadGroup(String(g.share_code))}
                className="w-full text-left px-3 py-2 rounded-xl border border-slate-200 hover:border-orange-300 flex items-center justify-between text-xs cursor-pointer"
              >
                <span className="font-semibold">
                  {String(g.title)} ({String(g.share_code)})
                </span>
                <span className="text-slate-500">
                  {String(g.status)} · ₹{String(g.total)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {group && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-orange-200 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 break-words">
                  {group.title}{" "}
                  <span className="text-xs font-mono text-orange-600">
                    #{group.share_code}
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  {group.city} · Status:{" "}
                  <span className="font-semibold">{group.status}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => void loadGroup(group.share_code)}
                  className="p-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                  title="Refresh Circle"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    showQr
                      ? "bg-orange-500 border-orange-500 text-white"
                      : "bg-white border-slate-200 text-slate-700"
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {showQr ? "Hide QR" : "Show QR"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(shareUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-orange-50 border border-orange-200 text-orange-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? "Copied Link!" : "Copy Share Link"}
                </button>
                <button
                  type="button"
                  onClick={() => setGroup(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Back
                </button>
              </div>
            </div>

            {showQr && (
              <div className="rounded-xl border border-orange-200 bg-orange-50/40 p-3.5 flex flex-col sm:flex-row items-center gap-4">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt={`QR code to join Smart Circle ${group.share_code}`}
                    className="w-28 h-28 rounded-xl border border-orange-200 bg-white p-1.5 shrink-0"
                  />
                )}
                <div className="space-y-1.5 text-xs w-full min-w-0 flex-1">
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-orange-500" />
                    Easy Join via QR Code or Direct Link
                  </p>
                  <p className="text-slate-600">
                    Friends can scan this QR code on their phone or open the
                    link below to join with their own diet and allergies:
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(shareUrl);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-orange-500 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                    >
                      {copied ? "Copied!" : "Copy"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-xl bg-orange-50/70 border border-orange-100 p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-orange-800 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  Smart Circle Shield: Diet ={" "}
                  <span className="uppercase">{group.effective_diet}</span> ·
                  Blocked Allergens:{" "}
                  {group.blocked_allergens.join(", ") || "none"}
                </p>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-600">
                    Billing:
                  </span>
                  {token && userId === group.owner_user_id && group.status === "OPEN" && !group.participants.some((p) => p.paid) ? (
                    <div className="inline-flex rounded-lg border border-orange-200 bg-white overflow-hidden">
                      <button
                        type="button"
                        onClick={async () => {
                          const updated = (await api.updateGroupBillingMode(
                            token,
                            group.share_code,
                            "SPLIT_INDIVIDUAL"
                          )) as unknown as GroupState;
                          setGroup(updated);
                        }}
                        className={`px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                          group.billing_mode === "SPLIT_INDIVIDUAL"
                            ? "bg-orange-500 text-white"
                            : "text-slate-600 hover:bg-orange-50"
                        }`}
                      >
                        Individual Pay
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const updated = (await api.updateGroupBillingMode(
                            token,
                            group.share_code,
                            "HOST_PAYS"
                          )) as unknown as GroupState;
                          setGroup(updated);
                        }}
                        className={`px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                          (group.billing_mode ?? "HOST_PAYS") === "HOST_PAYS"
                            ? "bg-orange-500 text-white"
                            : "text-slate-600 hover:bg-orange-50"
                        }`}
                      >
                        Host Pays All
                      </button>
                    </div>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-white border border-orange-200 font-bold text-orange-700 text-[11px]">
                      {group.billing_mode === "SPLIT_INDIVIDUAL"
                        ? "Pay Individually"
                        : "Host Pays Full Bill"}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {group.participants.map((p) => {
                  const split = p.share_total ?? memberTotals.get(p.display_name) ?? 0;
                  return (
                    <span
                      key={p.id}
                      className={`px-2.5 py-0.5 rounded-full border text-[11px] ${
                        p.paid
                          ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                          : "bg-white border-orange-200 text-slate-700"
                      }`}
                    >
                      {p.display_name} ({p.diet}
                      {p.allergens.length > 0
                        ? `, no ${p.allergens.join("/")}`
                        : ""}
                      ) · <strong className="text-orange-600">₹{split}</strong>
                      {p.paid && " · Paid ✓"}
                    </span>
                  );
                })}
              </div>
            </div>

            {group.warnings.length > 0 && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                {group.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            )}
          </div>

          {!participantId && group.status === "OPEN" && (
            <form
              onSubmit={handleJoin}
              className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3"
            >
              <h4 className="text-sm font-bold text-slate-900">
                Join Smart Circle with Your Diet & Allergies
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="Your name"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm"
                />
                <select
                  value={joinDiet}
                  onChange={(e) => setJoinDiet(e.target.value as DietType)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm bg-white"
                >
                  <option value="veg">Veg</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALLERGENS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() =>
                      setJoinAllergens((prev) =>
                        prev.includes(a)
                          ? prev.filter((x) => x !== a)
                          : [...prev, a]
                      )
                    }
                    className={`px-2.5 py-1 rounded-full text-xs border cursor-pointer ${
                      joinAllergens.includes(a)
                        ? "bg-orange-500 text-white border-orange-500"
                        : "bg-slate-50 text-slate-600 border-slate-200"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl bg-orange-500 text-white text-sm font-semibold cursor-pointer"
              >
                Join Smart Circle
              </button>
            </form>
          )}

          {group.status === "OPEN" && (
            <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Store className="w-4 h-4 text-orange-500" />
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      {group.restaurant
                        ? `Selected Restaurant: ${group.restaurant.name}`
                        : "Add Your Favourite Restaurant to Order Together"}
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      {group.restaurant
                        ? `${group.restaurant.cuisine} · ${group.restaurant.city} — Everyone adds safe dishes from this kitchen.`
                        : `Pick any open restaurant in ${group.city} below so the whole Circle can browse and order together.`}
                    </p>
                  </div>
                </div>
                {group.restaurant && (
                  <button
                    type="button"
                    onClick={() => setPickingRestaurant((v) => !v)}
                    className="px-3 py-1.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-bold cursor-pointer"
                  >
                    {pickingRestaurant ? "Hide Restaurants" : "Change Restaurant"}
                  </button>
                )}
              </div>

              {(pickingRestaurant || !group.restaurant) && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 sm:top-2.5" />
                      <input
                        type="text"
                        value={restQuery}
                        onChange={(e) => setRestQuery(e.target.value)}
                        placeholder={`Search favourite restaurant or cuisine in ${group.city}...`}
                        className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-base sm:text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void api
                          .listGroupRestaurants(group.share_code, restQuery)
                          .then((r) => setGroupRestaurants(r.restaurants))
                      }
                      className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                    >
                      Find
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                    {groupRestaurants
                      .filter((r) =>
                        restQuery.trim()
                          ? r.name
                              .toLowerCase()
                              .includes(restQuery.trim().toLowerCase()) ||
                            r.cuisine
                              .toLowerCase()
                              .includes(restQuery.trim().toLowerCase())
                          : true
                      )
                      .map((r) => {
                        const isSelected = group.restaurant?.id === r.id;
                        return (
                          <div
                            key={r.id}
                            className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs ${
                              isSelected
                                ? "border-orange-400 bg-orange-50/70"
                                : "border-slate-200 bg-white"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate">
                                {r.name}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {r.cuisine} · ★ {r.rating} ·{" "}
                                {r.safe_dishes_count} safe
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={isSelected}
                              onClick={() => void handleSelectRestaurant(r.id)}
                              className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:bg-emerald-100 disabled:text-emerald-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                            >
                              {isSelected ? "Selected ✓" : "Select"}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {participantId && group.status === "OPEN" && (
              <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3">
                <h4 className="text-sm font-bold text-slate-900">
                  {group.restaurant
                    ? `Safe Menu · ${group.restaurant.name}`
                    : "Safe Dishes for Everyone in Circle"}
                </h4>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 sm:top-2.5" />
                    <input
                      type="text"
                      value={dishQuery}
                      onChange={(e) => setDishQuery(e.target.value)}
                      placeholder="Filter safe dishes..."
                      className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-base sm:text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void api
                        .searchGroupDishes(group.share_code, dishQuery)
                        .then((r) => setDishes(r.dishes))
                    }
                    className="px-3 py-1.5 rounded-xl bg-orange-50 border border-orange-200 text-orange-700 text-xs font-semibold cursor-pointer shrink-0"
                  >
                    Search
                  </button>
                </div>

                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {dishes.map((d) => {
                    const existing = group.items.find(
                      (i) =>
                        i.dish_id === d.id && i.participant_id === participantId
                    );
                    return (
                      <div
                        key={d.id}
                        className="rounded-xl border border-slate-200 p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {d.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {d.restaurant_name} · ₹{d.price}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleSetItemQty(
                              participantId,
                              d.id,
                              (existing?.quantity ?? 0) + 1
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-orange-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3">
              <h4 className="text-sm font-bold text-slate-900">
                Smart Circle Cart{" "}
                {group.restaurant ? `(${group.restaurant.name})` : ""}
              </h4>
              {group.items.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No items added yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {group.items.map((item) => {
                    const canEdit =
                      group.status === "OPEN" &&
                      (item.participant_id === participantId ||
                        userId === group.owner_user_id);
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between text-xs border-b border-slate-100 pb-2 gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 break-words">
                            {item.quantity}× {item.dish_name}
                          </p>
                          <p className="text-slate-500">
                            Added by {item.participant_name}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {canEdit && (
                            <div className="flex items-center border border-orange-200 rounded-lg overflow-hidden">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleSetItemQty(
                                    item.participant_id,
                                    item.dish_id,
                                    item.quantity - 1
                                  )
                                }
                                className="p-1 hover:bg-orange-50 text-orange-700 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="px-1.5 font-bold">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleSetItemQty(
                                    item.participant_id,
                                    item.dish_id,
                                    item.quantity + 1
                                  )
                                }
                                className="p-1 hover:bg-orange-50 text-orange-700 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                          <span className="font-bold">₹{item.line_total}</span>
                        </div>
                      </div>
                    );
                  })}
                  <div className="flex justify-between font-bold text-sm pt-2">
                    <span>Circle Total</span>
                    <span className="text-orange-600">₹{group.total}</span>
                  </div>
                </div>
              )}

              {group.status === "ORDERED" ? (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  {group.billing_mode === "SPLIT_INDIVIDUAL"
                    ? "All individual Smart Circle shares have been paid and ordered!"
                    : "Smart Circle order has been placed by the host!"}
                </div>
              ) : group.billing_mode === "SPLIT_INDIVIDUAL" ? (
                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-semibold text-slate-600">
                    Individual Split Payment — each person pays only for their own items:
                  </p>
                  {group.participants
                    .filter(
                      (p) =>
                        (p.share_total ?? memberTotals.get(p.display_name) ?? 0) >
                        0
                    )
                    .map((p) => {
                      const share =
                        p.share_total ?? memberTotals.get(p.display_name) ?? 0;
                      const isMeOrHost =
                        p.id === participantId || userId === group.owner_user_id;
                      return (
                        <div
                          key={p.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs bg-slate-50/70"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900">
                              {p.display_name}
                            </p>
                            <p className="text-slate-500">
                              Share: <strong className="text-orange-600">₹{share}</strong>
                              {p.paid && p.payment_method
                                ? ` · Paid via ${p.payment_method}`
                                : ""}
                            </p>
                          </div>
                          {p.paid ? (
                            <span className="self-start sm:self-auto px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-700 font-bold">
                              Paid ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={
                                loading ||
                                group.warnings.length > 0 ||
                                !isMeOrHost
                              }
                              onClick={() => onProceedShareCheckout?.(group, p)}
                              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-bold cursor-pointer text-center"
                            >
                              {p.id === participantId
                                ? `Pay My Share (₹${share})`
                                : `Pay Share (₹${share})`}
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              ) : (
                userId === group.owner_user_id &&
                group.items.length > 0 && (
                  <button
                    type="button"
                    disabled={loading || group.warnings.length > 0}
                    onClick={() => onProceedToCheckout?.(group)}
                    className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                  >
                    Host Confirm & Proceed to Payment (₹{group.total})
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
