import { CheckCircle2, Clock, Package, XCircle } from "lucide-react";
import type { OrderView } from "../types.ts";

const TIMELINE_STEPS = [
  { key: "PLACED", short: "Placed", full: "PLACED" },
  { key: "ACCEPTED", short: "Accepted", full: "ACCEPTED" },
  { key: "PREPARING", short: "Prep", full: "PREPARING" },
  { key: "OUT_FOR_DELIVERY", short: "On Way", full: "OUT FOR DELIVERY" },
  { key: "DELIVERED", short: "Done", full: "DELIVERED" },
] as const;

export function OrdersView({
  orders,
  loading,
  error,
  onCancelOrder,
  onRefresh,
}: {
  orders: OrderView[];
  loading: boolean;
  error: string | null;
  onCancelOrder: (orderId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  if (loading && orders.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-orange-100 p-8 text-center text-sm text-slate-500">
        Loading your orders...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold text-slate-900">Your Orders</h3>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="text-xs font-semibold text-orange-600 hover:underline cursor-pointer"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-orange-100 p-10 text-center">
          <Package className="w-8 h-8 text-orange-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-700">No orders yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Order through Twiggy Genie or browse restaurants to place your first
            meal.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const canCancel =
              order.status === "PLACED" || order.status === "ACCEPTED";
            const isCancelled = order.status === "CANCELLED";
            const activeIndex = TIMELINE_STEPS.findIndex(
              (s) => s.key === order.status
            );

            return (
              <div
                key={order.order_id}
                className="bg-white rounded-2xl border border-orange-100 p-3.5 sm:p-4 shadow-2xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-slate-500">
                      {order.order_number}
                    </p>
                    <h4 className="font-bold text-slate-900 break-words">
                      {order.restaurant.name} · ₹{order.total}
                    </h4>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                        isCancelled
                          ? "bg-red-100 text-red-700"
                          : order.status === "DELIVERED"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-orange-100 text-orange-700"
                      }`}
                    >
                      {order.status.replace(/_/g, " ")}
                    </span>
                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => void onCancelOrder(order.order_id)}
                        className="px-2.5 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    )}
                  </div>
                </div>

                {!isCancelled && (
                  <div className="grid grid-cols-5 gap-1 pt-1">
                    {TIMELINE_STEPS.map((step, idx) => {
                      const done = activeIndex >= idx;
                      return (
                        <div key={step.key} className="space-y-1 min-w-0">
                          <div
                            className={`h-1.5 rounded-full ${
                              done ? "bg-orange-500" : "bg-slate-200"
                            }`}
                          />
                          <p
                            className={`text-[10px] font-semibold truncate ${
                              done ? "text-orange-700" : "text-slate-400"
                            }`}
                          >
                            <span className="sm:hidden">{step.short}</span>
                            <span className="hidden sm:inline">{step.full}</span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="text-xs text-slate-600 space-y-1 pt-1 border-t border-slate-100">
                  {order.items.map((item) => (
                    <div key={item.dish_id} className="flex justify-between gap-2">
                      <span className="min-w-0 break-words">
                        {item.quantity}× {item.dish_name}
                      </span>
                      <span className="shrink-0 font-medium">₹{item.line_total}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
                  <span className="flex items-center gap-1 shrink-0">
                    <Clock className="w-3.5 h-3.5 text-orange-500" />
                    ETA: {order.eta_minutes} mins
                  </span>
                  <span className="flex items-center gap-1 min-w-0">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span className="truncate">
                      {order.history[order.history.length - 1]?.note}
                    </span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
