import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Link2,
  Plus,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { api, ApiError } from "../lib/api.ts";
import type { DietType } from "../types.ts";

interface GroupState {
  id: string;
  share_code: string;
  title: string;
  status: string;
  order_id: string | null;
  city: string;
  owner_user_id: string;
  restaurant: { id: string; name: string; city: string; cuisine: string } | null;
  effective_diet: string;
  blocked_allergens: string[];
  participants: Array<{
    id: string;
    display_name: string;
    diet: string;
    allergens: string[];
  }>;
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
  onOrderPlaced,
}: {
  token: string | null;
  userId: string | null;
  initialShareCode?: string | null;
  onOrderPlaced?: () => void;
}) {
  const [title, setTitle] = useState("Team Lunch");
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

  const loadGroup = async (code: string) => {
    setLoading(true);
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
      const dRes = await api.searchGroupDishes(g.share_code);
      setDishes(dRes.dishes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load group.");
    } finally {
      setLoading(false);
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
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialShareCode, token]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const g = (await api.createGroup(token, title)) as unknown as GroupState;
      setGroup(g);
      setParticipantId(g.participants[0]?.id ?? null);
      const dRes = await api.searchGroupDishes(g.share_code);
      setDishes(dRes.dishes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create group.");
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
      setError(err instanceof ApiError ? err.message : "Could not join group.");
    } finally {
      setLoading(false);
    }
  };

  const handleAddItem = async (dishId: string) => {
    if (!group || !participantId) return;
    setError(null);
    try {
      const updated = (await api.addGroupItem(group.share_code, {
        participant_id: participantId,
        dish_id: dishId,
        quantity: 1,
      })) as unknown as GroupState;
      setGroup(updated);
      const dRes = await api.searchGroupDishes(group.share_code, dishQuery);
      setDishes(dRes.dishes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Cannot add dish.");
    }
  };

  const handleConfirmGroupOrder = async () => {
    if (!token || !group) return;
    if (group.needs_extra_approval) {
      const ok = window.confirm(
        `Group order total is ₹${group.total} (> ₹2,000). Confirm extra approval to place this group order?`
      );
      if (!ok) return;
    }
    setLoading(true);
    setError(null);
    try {
      await api.confirmGroupOrder(
        token,
        group.share_code,
        group.needs_extra_approval
      );
      await loadGroup(group.share_code);
      onOrderPlaced?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to place order.");
    } finally {
      setLoading(false);
    }
  };

  const shareUrl = group
    ? `${window.location.origin}/group/${group.share_code}`
    : "";

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {!group && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {token && (
            <form
              onSubmit={handleCreate}
              className="bg-white rounded-2xl border border-orange-100 p-5 space-y-3 shadow-2xs"
            >
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-orange-500" />
                <h3 className="font-bold text-slate-900">
                  Start a Group Order
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                Share a link with friends. Every dish is automatically checked
                against the strictest diet and all allergies in the group.
              </p>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                placeholder="Team Lunch"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold cursor-pointer"
              >
                Create Shareable Group Link
              </button>
            </form>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (shareInput.trim()) void loadGroup(shareInput.trim());
            }}
            className="bg-white rounded-2xl border border-orange-100 p-5 space-y-3 shadow-2xs"
          >
            <div className="flex items-center gap-2">
              <Link2 className="w-5 h-5 text-orange-500" />
              <h3 className="font-bold text-slate-900">Join by Share Code</h3>
            </div>
            <p className="text-xs text-slate-500">
              Enter a group share code (or open a `/group/CODE` link directly in
              an incognito window).
            </p>
            <input
              type="text"
              value={shareInput}
              onChange={(e) => setShareInput(e.target.value)}
              placeholder="e.g. A1B2C3D4"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm uppercase"
            />
            <button
              type="submit"
              disabled={loading || !shareInput.trim()}
              className="w-full py-2 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-700 text-sm font-semibold cursor-pointer"
            >
              Open Group Order
            </button>
          </form>
        </div>
      )}

      {!group && myGroups.length > 0 && (
        <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-2">
          <h4 className="text-sm font-bold text-slate-900">
            Your Recent Group Sessions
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
          <div className="bg-white rounded-2xl border border-orange-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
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
              <div className="flex items-center gap-2">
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

            <div className="rounded-xl bg-orange-50/70 border border-orange-100 p-3 text-xs space-y-1">
              <p className="font-semibold text-orange-800 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                Combined Group Safety Rules: Diet ={" "}
                <span className="uppercase">{group.effective_diet}</span> ·
                Blocked Allergens:{" "}
                {group.blocked_allergens.join(", ") || "none"}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {group.participants.map((p) => (
                  <span
                    key={p.id}
                    className="px-2 py-0.5 rounded-full bg-white border border-orange-200 text-[11px] text-slate-700"
                  >
                    {p.display_name} ({p.diet}
                    {p.allergens.length > 0
                      ? `, no ${p.allergens.join("/")}`
                      : ""}
                    )
                  </span>
                ))}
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
                Join with Your Diet & Allergies
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="Your name"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
                <select
                  value={joinDiet}
                  onChange={(e) => setJoinDiet(e.target.value as DietType)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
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
                className="px-4 py-2 rounded-xl bg-orange-500 text-white text-sm font-semibold cursor-pointer"
              >
                Join Group Order
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {participantId && group.status === "OPEN" && (
              <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3">
                <h4 className="text-sm font-bold text-slate-900">
                  Safe Dishes for Everyone
                </h4>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={dishQuery}
                      onChange={(e) => setDishQuery(e.target.value)}
                      placeholder="Filter safe dishes..."
                      className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void api
                        .searchGroupDishes(group.share_code, dishQuery)
                        .then((r) => setDishes(r.dishes))
                    }
                    className="px-3 py-1.5 rounded-xl bg-orange-50 border border-orange-200 text-orange-700 text-xs font-semibold cursor-pointer"
                  >
                    Search
                  </button>
                </div>

                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {dishes.map((d) => (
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
                        onClick={() => void handleAddItem(d.id)}
                        className="px-2.5 py-1 rounded-lg bg-orange-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-orange-100 p-4 space-y-3">
              <h4 className="text-sm font-bold text-slate-900">
                Group Cart {group.restaurant ? `(${group.restaurant.name})` : ""}
              </h4>
              {group.items.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No items added yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between text-xs border-b border-slate-100 pb-2"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {item.quantity}× {item.dish_name}
                        </p>
                        <p className="text-slate-500">
                          Added by {item.participant_name}
                        </p>
                      </div>
                      <span className="font-bold">₹{item.line_total}</span>
                    </div>
                  ))}
                  <div className="flex justify-between font-bold text-sm pt-2">
                    <span>Group Total</span>
                    <span className="text-orange-600">₹{group.total}</span>
                  </div>
                </div>
              )}

              {group.status === "ORDERED" ? (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  Group order has been placed by the host!
                </div>
              ) : (
                userId === group.owner_user_id &&
                group.items.length > 0 && (
                  <button
                    type="button"
                    disabled={loading || group.warnings.length > 0}
                    onClick={() => void handleConfirmGroupOrder()}
                    className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                  >
                    Host Confirm & Place Group Order (₹{group.total})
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
