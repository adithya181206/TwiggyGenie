import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, XCircle } from "lucide-react";
import type { OrderPreview } from "../types.ts";

export function ConfirmationCard({
  preview,
  onConfirm,
  onCancel,
  onRepreview,
  busy,
}: {
  preview: OrderPreview;
  onConfirm: (confirmationId: string, extraApproval: boolean) => Promise<void>;
  onCancel: () => void;
  onRepreview: () => Promise<void>;
  busy?: boolean;
}) {
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(
      0,
      Math.floor((new Date(preview.expires_at).getTime() - Date.now()) / 1000)
    )
  );
  const [firstApprovalDone, setFirstApprovalDone] = useState(false);

  useEffect(() => {
    const tick = () => {
      const diff = Math.floor(
        (new Date(preview.expires_at).getTime() - Date.now()) / 1000
      );
      setSecondsLeft(Math.max(0, diff));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [preview.expires_at, preview.confirmation_id]);

  const expired = secondsLeft <= 0;

  return (
    <div className="rounded-2xl border border-orange-200 bg-white shadow-sm overflow-hidden">
      <div className="bg-orange-50/90 px-3.5 sm:px-4 py-3 border-b border-orange-100 flex items-start sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-wide text-orange-700">
            Order Confirmation Preview
          </p>
          <p className="text-sm font-bold text-slate-900 break-words">
            {preview.restaurant.name} · {preview.restaurant.city}
          </p>
        </div>
        <div
          className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 ${
            expired
              ? "bg-red-100 text-red-700"
              : "bg-white text-orange-700 border border-orange-200"
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          {expired
            ? "Expired"
            : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`}
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3">
        <div className="divide-y divide-slate-100 text-sm">
          {preview.itemised_bill.map((item) => (
            <div
              key={item.dish_id}
              className="py-1.5 flex items-center justify-between gap-2"
            >
              <span className="text-slate-700 min-w-0 break-words">
                <span className="font-semibold">{item.quantity}×</span>{" "}
                {item.dish_name}
              </span>
              <span className="font-medium text-slate-900 shrink-0">
                ₹{item.line_total}
              </span>
            </div>
          ))}
        </div>

        <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-sm font-bold text-slate-900">
          <span>Total (ETA ~{preview.eta_minutes} mins)</span>
          <span className="text-base text-orange-600">₹{preview.total}</span>
        </div>

        {preview.needs_extra_approval && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
              Extra Approval Required
            </div>
            <ul className="list-disc pl-5 space-y-0.5">
              {preview.reasons.map((r, idx) => (
                <li key={idx}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {expired ? (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-red-800">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              This confirmation expired. Refresh preview to place your order.
            </span>
            <button
              type="button"
              onClick={() => void onRepreview()}
              disabled={busy}
              className="px-3 py-2 sm:py-1.5 rounded-lg bg-orange-500 text-white font-semibold hover:bg-orange-600 cursor-pointer shrink-0 text-center"
            >
              Re-preview
            </button>
          </div>
        ) : preview.needs_extra_approval && !firstApprovalDone ? (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setFirstApprovalDone(true)}
              disabled={busy}
              className="flex-1 py-2.5 sm:py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Yes, Review Final Approval
            </button>
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="py-2.5 sm:py-2 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold flex items-center justify-center gap-1 cursor-pointer"
            >
              <XCircle className="w-4 h-4 shrink-0" />
              Cancel
            </button>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            {preview.needs_extra_approval && firstApprovalDone && (
              <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Second confirmation: Click below to confirm placing this ₹
                {preview.total} order.
              </p>
            )}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void onConfirm(
                    preview.confirmation_id,
                    preview.needs_extra_approval
                  )
                }
                disabled={busy}
                className="flex-1 py-2.5 sm:py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {busy
                  ? "Preparing Checkout..."
                  : preview.needs_extra_approval
                    ? "Confirm Extra Approval & Pay"
                    : "Proceed to Payment"}
              </button>
              <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="py-2.5 sm:py-2 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer text-center"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
