import { useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Lock,
  ShieldCheck,
  Smartphone,
  Wallet,
  Banknote,
} from "lucide-react";

export interface CheckoutPayload {
  kind: "single" | "group" | "group_share" | "multi";
  restaurantName: string;
  city: string;
  etaMinutes?: number;
  items: Array<{
    name: string;
    quantity: number;
    line_total: number;
    sublabel?: string;
  }>;
  total: number;
  confirmationId?: string;
  shareCode?: string;
  participantId?: string;
  extraApproval: boolean;
  deliveryAddress: string;
}

type PaymentTab = "upi" | "card" | "wallet" | "cod";

export function PaymentCheckoutView({
  checkout,
  onCompletePayment,
  onBack,
  onGoToOrders,
}: {
  checkout: CheckoutPayload;
  onCompletePayment: (paymentInfo: {
    methodLabel: string;
    paymentRef: string;
  }) => Promise<{ order_number: string; eta_minutes?: number }>;
  onBack: () => void;
  onGoToOrders: () => void;
}) {
  const [tab, setTab] = useState<PaymentTab>("upi");
  const [upiApp, setUpiApp] = useState("Google Pay");
  const [upiId, setUpiId] = useState("diner@okaxis");
  const [cardNumber, setCardNumber] = useState("4242 4242 4242 4242");
  const [cardExpiry, setCardExpiry] = useState("12/28");
  const [cardCvv, setCardCvv] = useState("123");
  const [cardName, setCardName] = useState("Twiggy Diner");
  const [walletApp, setWalletApp] = useState("Twiggy Money");

  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    orderNumber: string;
    paymentRef: string;
    methodLabel: string;
    amount: number;
    etaMinutes?: number;
  } | null>(null);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (tab === "upi" && !upiId.includes("@")) {
      setError("Enter a valid UPI ID (e.g. name@okaxis).");
      return;
    }
    if (tab === "card" && cardNumber.replace(/\s+/g, "").length < 12) {
      setError("Enter a valid 12–16 digit card number.");
      return;
    }

    const methodLabel =
      tab === "upi"
        ? `UPI (${upiApp})`
        : tab === "card"
          ? `Card •••• ${cardNumber.replace(/\s+/g, "").slice(-4)}`
          : tab === "wallet"
            ? `Wallet (${walletApp})`
            : "Pay on Delivery (Cash/UPI)";

    const paymentRef = `PAY-${Date.now().toString(36).toUpperCase()}`;

    setPaying(true);
    try {
      const placed = await onCompletePayment({ methodLabel, paymentRef });
      setReceipt({
        orderNumber: placed.order_number,
        paymentRef,
        methodLabel,
        amount: checkout.total,
        etaMinutes: placed.eta_minutes ?? checkout.etaMinutes,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Payment verification failed."
      );
    } finally {
      setPaying(false);
    }
  };

  if (receipt) {
    return (
      <div className="max-w-lg mx-auto bg-white rounded-2xl border border-emerald-200 p-5 sm:p-8 shadow-sm text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
            Payment Successful
          </p>
          <h2 className="text-2xl font-bold text-slate-900 mt-1">
            ₹{receipt.amount} Paid
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Order <span className="font-mono font-bold">{receipt.orderNumber}</span>{" "}
            sent to {checkout.restaurantName}
          </p>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-left text-xs space-y-2">
          <div className="flex justify-between">
            <span className="text-slate-500">Transaction Reference</span>
            <span className="font-mono font-bold text-slate-900">
              {receipt.paymentRef}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Payment Method</span>
            <span className="font-semibold text-slate-900">
              {receipt.methodLabel}
            </span>
          </div>
          {receipt.etaMinutes && (
            <div className="flex justify-between">
              <span className="text-slate-500">Estimated Delivery</span>
              <span className="font-semibold text-orange-600">
                ~{receipt.etaMinutes} mins
              </span>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <span className="text-slate-500 shrink-0">Delivering To</span>
            <span className="font-medium text-slate-800 text-right min-w-0 truncate">
              {checkout.deliveryAddress}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onGoToOrders}
          className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold cursor-pointer"
        >
          Track Live Order Status
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-orange-600 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Order
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-3 bg-white rounded-2xl border border-orange-100 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Twiggy Pay Checkout
              </h2>
              <p className="text-xs text-slate-500">
                Select a payment method to complete your order
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
              <Lock className="w-3 h-3" />
              256-bit Secure
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                ["upi", "UPI", Smartphone],
                ["card", "Card", CreditCard],
                ["wallet", "Wallets", Wallet],
                ["cod", "Cash / POD", Banknote],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer transition ${
                  tab === id
                    ? "bg-orange-50 border-orange-500 text-orange-700"
                    : "bg-white border-slate-200 text-slate-600 hover:border-orange-200"
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handlePay} className="space-y-4">
            {tab === "upi" && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {["Google Pay", "PhonePe", "Paytm"].map((app) => (
                    <button
                      key={app}
                      type="button"
                      onClick={() => setUpiApp(app)}
                      className={`py-2 px-1.5 sm:px-3 rounded-xl border text-xs font-semibold cursor-pointer truncate ${
                        upiApp === app
                          ? "border-orange-500 bg-orange-50 text-orange-700"
                          : "border-slate-200 text-slate-600"
                      }`}
                    >
                      {app}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    UPI ID ({upiApp})
                  </label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="yourname@okaxis"
                    required
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-base sm:text-sm"
                  />
                </div>
              </div>
            )}

            {tab === "card" && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Card Number
                  </label>
                  <input
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-base sm:text-sm font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Valid Thru
                    </label>
                    <input
                      type="text"
                      value={cardExpiry}
                      onChange={(e) => setCardExpiry(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      CVV
                    </label>
                    <input
                      type="password"
                      maxLength={4}
                      value={cardCvv}
                      onChange={(e) => setCardCvv(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-base sm:text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Name on Card
                  </label>
                  <input
                    type="text"
                    value={cardName}
                    onChange={(e) => setCardName(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-base sm:text-sm"
                  />
                </div>
              </div>
            )}

            {tab === "wallet" && (
              <div className="space-y-2">
                {["Twiggy Money", "Amazon Pay", "Paytm Wallet"].map((w) => (
                  <label
                    key={w}
                    className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer text-sm ${
                      walletApp === w
                        ? "border-orange-500 bg-orange-50"
                        : "border-slate-200"
                    }`}
                  >
                    <span className="font-semibold text-slate-800">{w}</span>
                    <input
                      type="radio"
                      name="wallet"
                      checked={walletApp === w}
                      onChange={() => setWalletApp(w)}
                      className="accent-orange-500"
                    />
                  </label>
                ))}
              </div>
            )}

            {tab === "cod" && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900">
                Pay ₹{checkout.total} via Cash or UPI QR directly to the
                delivery partner at your doorstep.
              </div>
            )}

            <button
              type="submit"
              disabled={paying}
              className="w-full py-3 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-bold text-sm shadow-sm cursor-pointer"
            >
              {paying
                ? "Verifying Payment & Placing Order..."
                : tab === "cod"
                  ? `Place Order (Pay ₹${checkout.total} on Delivery)`
                  : `Pay ₹${checkout.total} & Place Order`}
            </button>

            <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-orange-500" />
              Simulated demo checkout — zero extra taxes or hidden fees added
            </p>
          </form>
        </div>

        <div className="lg:col-span-2 bg-white rounded-2xl border border-orange-100 p-4 sm:p-5 h-fit space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Bill Summary</h3>
          <div className="text-xs text-slate-500">
            <p className="font-semibold text-slate-800">
              {checkout.restaurantName}
            </p>
            <p>{checkout.city}</p>
            <p className="mt-1 text-[11px] break-words">
              Deliver to: {checkout.deliveryAddress}
            </p>
          </div>

          <div className="divide-y divide-slate-100 border-t border-slate-100 text-xs">
            {checkout.items.map((item, i) => (
              <div key={i} className="py-2 flex justify-between gap-2">
                <div className="min-w-0 break-words">
                  <span className="font-semibold">{item.quantity}×</span>{" "}
                  {item.name}
                  {item.sublabel && (
                    <p className="text-[10px] text-slate-400">{item.sublabel}</p>
                  )}
                </div>
                <span className="font-semibold text-slate-900 shrink-0">
                  ₹{item.line_total}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-3 space-y-1 text-xs">
            <div className="flex justify-between text-slate-500">
              <span>Taxes & Delivery Fee</span>
              <span className="text-emerald-600 font-semibold">₹0 (Free)</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 pt-1">
              <span>To Pay</span>
              <span className="text-orange-600">₹{checkout.total}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
