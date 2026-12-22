import { Minus, Plus, ShoppingBag, Trash2, Clock, AlertCircle, X } from "lucide-react";
import type { CartView } from "../types.ts";

export function CartPanel({
  cart,
  loading,
  onUpdateQty,
  onClear,
  onPreview,
  onCloseMobile,
}: {
  cart: CartView | null;
  loading: boolean;
  onUpdateQty: (dishId: string, quantity: number) => Promise<void>;
  onClear: () => Promise<void>;
  onPreview: () => Promise<void>;
  onCloseMobile?: () => void;
}) {
  const isEmpty = !cart || cart.items.length === 0;

  return (
    <div className="flex flex-col h-full bg-white border-l border-orange-100">
      <div className="px-4 py-3.5 border-b border-orange-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-5 h-5 text-orange-500" />
          <h2 className="font-bold text-slate-900">Live Cart</h2>
          {!isEmpty && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">
              {cart.items.reduce((s, i) => s + i.quantity, 0)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!isEmpty && (
            <button
              type="button"
              onClick={() => void onClear()}
              disabled={loading}
              className="text-xs text-slate-500 hover:text-red-600 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              aria-label="Close cart"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {isEmpty ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
            <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-400 flex items-center justify-center mb-3">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-700">
              Your cart is empty
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Ask Twiggy Genie for dishes or browse restaurants to add items.
            </p>
          </div>
        ) : (
          <>
            {cart.restaurant && (
              <div className="rounded-xl bg-orange-50/70 border border-orange-100 px-3 py-2">
                <p className="text-xs text-orange-700 font-semibold">
                  Ordering from
                </p>
                <p className="text-sm font-bold text-slate-900">
                  {cart.restaurant.name}
                </p>
                <p className="text-xs text-slate-500">
                  {cart.restaurant.cuisine} · {cart.restaurant.city}
                </p>
              </div>
            )}

            {cart.warnings.length > 0 && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
                {cart.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2.5">
              {cart.items.map((item) => (
                <div
                  key={item.dish_id}
                  className="rounded-xl border border-slate-200 p-3 bg-white flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {item.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      ₹{item.unit_price} each ·{" "}
                      <span className="uppercase">{item.veg_type}</span>
                      {item.jain_friendly ? " · Jain" : ""}
                    </p>
                    {item.allergens.length > 0 && (
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Allergens: {item.allergens.join(", ")}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className="text-sm font-bold text-slate-900">
                      ₹{item.line_total}
                    </span>
                    <div className="flex items-center border border-orange-200 rounded-lg overflow-hidden bg-orange-50/40">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() =>
                          void onUpdateQty(item.dish_id, item.quantity - 1)
                        }
                        className="p-1.5 hover:bg-orange-100 text-orange-700 cursor-pointer"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-2 text-xs font-bold text-slate-900">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() =>
                          void onUpdateQty(item.dish_id, item.quantity + 1)
                        }
                        className="p-1.5 hover:bg-orange-100 text-orange-700 cursor-pointer"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {!isEmpty && (
        <div className="p-4 border-t border-orange-100 bg-orange-50/40 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-orange-500" />
              Estimated ETA
            </span>
            <span className="font-semibold text-slate-900">
              {cart.eta_minutes} mins
            </span>
          </div>
          <div className="flex items-center justify-between text-base font-bold text-slate-900">
            <span>Total</span>
            <span className="text-orange-600">₹{cart.total}</span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onPreview()}
            className="w-full py-2.5 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold text-sm shadow-sm transition cursor-pointer"
          >
            {loading ? "Updating..." : "Preview & Confirm Order"}
          </button>
        </div>
      )}
    </div>
  );
}
