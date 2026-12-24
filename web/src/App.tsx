import { useEffect, useState } from "react";
import {
  LogOut,
  MessageSquare,
  Package,
  Plug,
  ShoppingBag,
  Sparkles,
  Store,
  User as UserIcon,
  Users,
  UtensilsCrossed,
} from "lucide-react";
import { AuthView } from "./components/AuthView.tsx";
import { CartPanel } from "./components/CartDrawer.tsx";
import { ChatView } from "./components/ChatView.tsx";
import { ConnectMcpView } from "./components/ConnectMcpView.tsx";
import { DineoutView } from "./components/DineoutView.tsx";
import {
  GroupOrderView,
  type GroupParticipantState,
  type GroupState,
} from "./components/GroupOrderView.tsx";
import { OrdersView } from "./components/OrdersView.tsx";
import {
  PaymentCheckoutView,
  type CheckoutPayload,
} from "./components/PaymentCheckoutView.tsx";
import { ProfileView } from "./components/ProfileView.tsx";
import { RestaurantsView } from "./components/RestaurantsView.tsx";
import { api, ApiError, getApiUrl, streamGenieChat } from "./lib/api.ts";
import { detectTextLanguageAndLocale } from "./lib/language.ts";
import type {
  CartView,
  ChatMessageItem,
  MultiCartView,
  OrderPreview,
  OrderView,
  UserContext,
} from "./types.ts";

type TabId =
  | "chat"
  | "restaurants"
  | "dineout"
  | "orders"
  | "group"
  | "mcp"
  | "profile"
  | "checkout";

const TOKEN_STORAGE_KEY = "twiggy_genie_token";

function getInitialShareCode(): string | null {
  const m = window.location.pathname.match(/^\/group\/([a-zA-Z0-9]+)$/);
  return m ? m[1].toUpperCase() : null;
}

export default function App() {
  const [groupShareCode] = useState<string | null>(getInitialShareCode);
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_STORAGE_KEY)
  );
  const [user, setUser] = useState<UserContext | null>(null);
  const [booting, setBooting] = useState(Boolean(token));
  const [tab, setTab] = useState<TabId>(groupShareCode ? "group" : "chat");
  const [cartOpen, setCartOpen] = useState(false);

  const [cart, setCart] = useState<CartView | null>(null);
  const [multiCart, setMultiCart] = useState<MultiCartView | null>(null);
  const [multiRestaurantMode, setMultiRestaurantMode] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [sendingChat, setSendingChat] = useState(false);
  const [activeToolName, setActiveToolName] = useState<string | null>(null);
  const [preferredLanguage, setPreferredLanguage] = useState("auto");
  const [speechLocale, setSpeechLocale] = useState("en-IN");
  const [voiceReplies, setVoiceReplies] = useState(false);
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [usualChips, setUsualChips] = useState<string[]>([]);
  const [timePeriodLabel, setTimePeriodLabel] = useState("via /mcp");
  const [checkout, setCheckout] = useState<CheckoutPayload | null>(null);
  const [guestCheckout, setGuestCheckout] = useState<CheckoutPayload | null>(
    null
  );
  const [globalError, setGlobalError] = useState<string | null>(null);

  const refreshCarts = async (tok: string) => {
    const [c, mc] = await Promise.all([
      api.getCart(tok),
      api.getMultiCart(tok),
    ]);
    setCart(c);
    setMultiCart(mc);
    if (mc.restaurant_count > 1) {
      setMultiRestaurantMode(true);
    }
    return { cart: c, multiCart: mc };
  };

  const loadOrders = async (tok: string) => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const res = await api.listOrders(tok);
      setOrders(res.orders);
    } catch (err) {
      setOrdersError(
        err instanceof ApiError ? err.message : "Failed to load orders."
      );
    } finally {
      setOrdersLoading(false);
    }
  };

  useEffect(() => {
    if (!token) {
      setBooting(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const [u, c, mc, o, us, ts] = await Promise.all([
          api.getProfile(token),
          api.getCart(token),
          api.getMultiCart(token).catch(() => null),
          api.listOrders(token),
          api.getUsualOrders(token).catch(() => ({ usuals: [] })),
          api.getTimeSuggestions(token).catch(() => ({ period: "meal", suggestions: [] })),
        ]);
        if (!cancelled) {
          setUser(u);
          setCart(c);
          setMultiCart(mc);
          if (mc && mc.restaurant_count > 1) setMultiRestaurantMode(true);
          setOrders(o.orders);
          const chips: string[] = [];
          if (us.usuals.length > 0) {
            chips.push(`Order my usual (${us.usuals[0].dish_name})`);
          }
          if (ts.suggestions.length > 0) {
            chips.push(`Suggest ${ts.period} picks`);
            setTimePeriodLabel(`${ts.period.toUpperCase()} · via /mcp`);
          }
          setUsualChips(chips);
        }
      } catch {
        if (!cancelled) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token]);

  // Live SSE order status updates pushed to both Orders tab and Chat
  useEffect(() => {
    if (!token || !user) return;
    const url = getApiUrl(
      `/api/orders/stream?token=${encodeURIComponent(token)}`
    );
    const es = new EventSource(url);

    es.addEventListener("order_update", (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data) as {
          orderId: string;
          orderNumber: string;
          status: OrderView["status"];
          note: string;
        };
        setOrders((prev) =>
          prev.map((o) =>
            o.order_id === payload.orderId
              ? { ...o, status: payload.status }
              : o
          )
        );
        void api.listOrders(token).then((r) => setOrders(r.orders)).catch(() => {});
        setMessages((prev) => [
          ...prev,
          {
            id: `sys-${Date.now()}-${Math.random()}`,
            role: "system",
            content: `Order ${payload.orderNumber} update: ${payload.status.replace(/_/g, " ")} — ${payload.note}`,
          },
        ]);
      } catch {
        // ignore parse errors
      }
    });

    return () => {
      es.close();
    };
  }, [token, user]);

  const handleAuth = (newToken: string, newUser: UserContext) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(newUser);
    setMessages([]);
    void refreshCarts(newToken).catch(() => {});
    void loadOrders(newToken);
  };

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setCart(null);
    setMultiCart(null);
    setOrders([]);
    setMessages([]);
  };

  const handleSendMessage = async (text: string) => {
    if (!token || sendingChat) return;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      window.dispatchEvent(new Event("twiggy-tts-end"));
    }
    const clientLang = detectTextLanguageAndLocale(text);
    if (preferredLanguage === "auto") {
      setDetectedLanguage(clientLang.language);
    } else {
      setDetectedLanguage(preferredLanguage);
    }
    setGlobalError(null);
    const userMsgId = `user-${Date.now()}`;
    const assistantMsgId = `asst-${Date.now()}`;

    const historyPayload = messages
      .filter(
        (m) =>
          (m.role === "user" || m.role === "assistant") &&
          m.content.trim().length > 0
      )
      .slice(-20)
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content.slice(0, 8000),
      }));

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: text },
      {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        toolTrace: [],
        streaming: true,
      },
    ]);
    setSendingChat(true);
    setActiveToolName(null);

    try {
      await streamGenieChat(
        token,
        {
          message: text,
          history: historyPayload,
          hinglishMode: preferredLanguage === "Hindi / Hinglish",
          preferredLanguage,
        },
        {
          onToolStart(ev) {
            setActiveToolName(ev.name);
          },
          onToolResult(entry) {
            setActiveToolName(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, toolTrace: [...(m.toolTrace ?? []), entry] }
                  : m
              )
            );
          },
          onCart(nextCart) {
            setCart((prev) => {
              if ((prev?.items.length ?? 0) === 0 && nextCart.items.length > 0) {
                setCartOpen(true);
              } else if (
                nextCart.items.length === 0 &&
                (multiCart?.total_items ?? 0) === 0
              ) {
                setCartOpen(false);
              }
              return nextCart;
            });
            void api.getMultiCart(token).then(setMultiCart).catch(() => {});
          },
          onPreview(preview) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, preview } : m
              )
            );
          },
          onOrder(order) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, order } : m
              )
            );
            void loadOrders(token);
          },
          onTextDelta(delta) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: m.content + delta }
                  : m
              )
            );
          },
          onDone(result) {
            setCart(result.cart);
            void api.getMultiCart(token).then(setMultiCart).catch(() => {});
            if (result.detectedLanguage) {
              setDetectedLanguage(result.detectedLanguage);
            }
            if (voiceReplies && "speechSynthesis" in window && result.reply) {
              window.speechSynthesis.cancel();
              window.speechSynthesis.resume();
              // Keep utterance concise (<220 chars) + pick dynamic TTS voice/locale for reply script
              const cleanSpeech = result.reply
                .replace(/[*_`#]/g, "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 220);
              const replyLangInfo = detectTextLanguageAndLocale(cleanSpeech);
              const targetLocale =
                preferredLanguage !== "auto"
                  ? speechLocale
                  : replyLangInfo.speechLocale;
              const utter = new SpeechSynthesisUtterance(cleanSpeech);
              const voices = window.speechSynthesis.getVoices();
              const prefix = targetLocale.split("-")[0].toLowerCase();
              const matchedVoice =
                voices.find((v) => v.lang.toLowerCase() === targetLocale.toLowerCase()) ||
                voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ||
                voices.find((v) => v.lang.toLowerCase() === "en-in");
              if (matchedVoice) {
                utter.voice = matchedVoice;
                utter.lang = matchedVoice.lang;
              } else {
                utter.lang = "en-IN";
              }
              let settled = false;
              const finishTts = () => {
                if (settled) return;
                settled = true;
                window.dispatchEvent(new Event("twiggy-tts-end"));
              };
              const watchdog = window.setTimeout(finishTts, 16000);
              utter.onstart = () => {
                window.dispatchEvent(new Event("twiggy-tts-start"));
              };
              utter.onend = () => {
                window.clearTimeout(watchdog);
                finishTts();
              };
              utter.onerror = () => {
                window.clearTimeout(watchdog);
                finishTts();
              };
              window.speechSynthesis.speak(utter);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: result.reply,
                      toolTrace: result.toolTrace,
                      preview: result.preview,
                      order: result.order,
                      streaming: false,
                    }
                  : m
              )
            );
          },
          onError(message) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: `Error: ${message}`,
                      streaming: false,
                    }
                  : m
              )
            );
          },
        }
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content:
                  err instanceof Error
                    ? `Sorry, something went wrong: ${err.message}`
                    : "Failed to reach Genie.",
                streaming: false,
              }
            : m
        )
      );
    } finally {
      setSendingChat(false);
      setActiveToolName(null);
    }
  };

  const handleAddToCart = async (dishId: string, replaceRestaurant = false) => {
    if (!token) return;
    setCartBusy(true);
    setGlobalError(null);
    try {
      const updated = await api.addToCart(token, {
        dish_id: dishId,
        quantity: 1,
        mode: "add",
        replace_restaurant: replaceRestaurant,
      });
      setCart((prev) => {
        if ((prev?.items.length ?? 0) === 0 && updated.items.length > 0) {
          setCartOpen(true);
        }
        return updated;
      });
      const mc = await api.getMultiCart(token).catch(() => null);
      if (mc) setMultiCart(mc);
    } catch (err) {
      if (err instanceof ApiError && err.code === "RESTAURANT_CONFLICT") {
        throw err;
      }
      setGlobalError(
        err instanceof ApiError ? err.message : "Failed to update cart."
      );
    } finally {
      setCartBusy(false);
    }
  };

  const handleAddToMultiCart = async (dishId: string) => {
    if (!token) return;
    setCartBusy(true);
    setGlobalError(null);
    try {
      const prevCount = multiCart?.total_items ?? 0;
      const mc = await api.addMultiCartItem(token, {
        dish_id: dishId,
        quantity: 1,
        mode: "add",
      });
      setMultiCart(mc);
      setCart(mc.primary_cart);
      if (prevCount === 0 && mc.total_items > 0) {
        setCartOpen(true);
      }
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : "Failed to update multi-restaurant cart."
      );
    } finally {
      setCartBusy(false);
    }
  };

  const handleUpdateCartQty = async (dishId: string, quantity: number) => {
    if (!token) return;
    setCartBusy(true);
    setGlobalError(null);
    try {
      const updated = await api.addToCart(token, {
        dish_id: dishId,
        quantity: Math.max(0, quantity),
        mode: "set",
      });
      setCart(updated);
      const mc = await api.getMultiCart(token).catch(() => null);
      if (mc) setMultiCart(mc);
      if ((mc?.total_items ?? updated.items.length) === 0) {
        setCartOpen(false);
      }
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : "Failed to update quantity."
      );
    } finally {
      setCartBusy(false);
    }
  };

  const handleUpdateMultiQty = async (dishId: string, quantity: number) => {
    if (!token) return;
    setCartBusy(true);
    setGlobalError(null);
    try {
      const mc = await api.addMultiCartItem(token, {
        dish_id: dishId,
        quantity: Math.max(0, quantity),
        mode: "set",
      });
      setMultiCart(mc);
      setCart(mc.primary_cart);
      if (mc.total_items === 0) {
        setCartOpen(false);
      }
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : "Failed to update quantity."
      );
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setCartBusy(true);
    try {
      const mc = await api.clearMultiCart(token);
      setMultiCart(mc);
      setCart(mc.primary_cart);
      setCartOpen(false);
    } finally {
      setCartBusy(false);
    }
  };

  const [activePreview, setActivePreview] = useState<OrderPreview | null>(null);

  const handlePreviewFromUi = async (): Promise<OrderPreview | null> => {
    if (!token) return null;
    setCartBusy(true);
    setGlobalError(null);
    try {
      const preview = await api.previewOrder(token);
      setActivePreview(preview);
      setTab("chat");
      setCartOpen(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `prev-${Date.now()}`,
          role: "assistant",
          content: `Here is your order preview from ${preview.restaurant.name}. Please confirm to proceed to payment.`,
          preview,
        },
      ]);
      return preview;
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : "Could not preview order."
      );
      return null;
    } finally {
      setCartBusy(false);
    }
  };

  const handleStartCheckoutFromPreview = (
    confirmationId: string,
    extraApproval: boolean
  ) => {
    if (!user) return;
    // Find preview from messages or activePreview
    let matched: OrderPreview | null = activePreview;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].preview?.confirmation_id === confirmationId) {
        matched = messages[i].preview!;
        break;
      }
    }
    if (!matched) {
      // Fallback: place directly if preview metadata wasn't cached
      void handlePlaceOrderDirectly(confirmationId, extraApproval);
      return;
    }
    setCheckout({
      kind: "single",
      restaurantName: matched.restaurant.name,
      city: matched.restaurant.city,
      etaMinutes: matched.eta_minutes,
      items: matched.itemised_bill.map((i) => ({
        name: i.dish_name,
        quantity: i.quantity,
        line_total: i.line_total,
      })),
      total: matched.total,
      confirmationId,
      extraApproval,
      deliveryAddress: user.defaultAddress.addressLine,
    });
    setTab("checkout");
  };

  const handleStartCheckoutFromGroup = (group: GroupState) => {
    if (!user) return;
    if (group.needs_extra_approval) {
      const ok = window.confirm(
        `Smart Circle total is ₹${group.total} (> ₹2,000). Confirm extra approval before proceeding to payment?`
      );
      if (!ok) return;
    }
    setCheckout({
      kind: "group",
      restaurantName: group.restaurant?.name ?? "Smart Circle",
      city: group.city,
      items: group.items.map((i) => ({
        name: i.dish_name,
        quantity: i.quantity,
        line_total: i.line_total,
        sublabel: `Added by ${i.participant_name}`,
      })),
      total: group.total,
      shareCode: group.share_code,
      extraApproval: group.needs_extra_approval,
      deliveryAddress: user.defaultAddress.addressLine,
    });
    setTab("checkout");
  };

  const handleStartCheckoutFromGroupShare = (
    group: GroupState,
    participant: GroupParticipantState
  ) => {
    const myItems = group.items.filter(
      (i) => i.participant_id === participant.id
    );
    const shareTotal = myItems.reduce((s, i) => s + i.line_total, 0);
    if (shareTotal > 2000) {
      const ok = window.confirm(
        `Your Smart Circle share is ₹${shareTotal} (> ₹2,000). Confirm extra approval before payment?`
      );
      if (!ok) return;
    }
    const payload: CheckoutPayload = {
      kind: "group_share",
      restaurantName: `${group.restaurant?.name ?? "Smart Circle"} · ${participant.display_name}`,
      city: group.city,
      items: myItems.map((i) => ({
        name: i.dish_name,
        quantity: i.quantity,
        line_total: i.line_total,
      })),
      total: shareTotal,
      shareCode: group.share_code,
      participantId: participant.id,
      extraApproval: shareTotal > 2000,
      deliveryAddress:
        user?.defaultAddress.addressLine ?? `${group.city} (Circle Delivery Address)`,
    };
    if (!token || !user) {
      setGuestCheckout(payload);
      return;
    }
    setCheckout(payload);
    setTab("checkout");
  };

  const handleStartCheckoutMulti = () => {
    if (!user || !multiCart || multiCart.buckets.length === 0) return;
    if (multiCart.needs_extra_approval) {
      const ok = window.confirm(
        `Combined multi-restaurant total is ₹${multiCart.grand_total} (${multiCart.approval_reasons.join("; ")}). Confirm extra approval before proceeding to payment?`
      );
      if (!ok) return;
    }
    setCartOpen(false);
    setCheckout({
      kind: "multi",
      restaurantName: `${multiCart.restaurant_count} Restaurants (${multiCart.buckets.map((b) => b.restaurant.name).join(" + ")})`,
      city: user.defaultAddress.city,
      etaMinutes: Math.max(...multiCart.buckets.map((b) => b.eta_minutes)),
      items: multiCart.buckets.flatMap((b) =>
        b.items.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          line_total: i.line_total,
          sublabel: b.restaurant.name,
        }))
      ),
      total: multiCart.grand_total,
      extraApproval: multiCart.needs_extra_approval,
      deliveryAddress: user.defaultAddress.addressLine,
    });
    setTab("checkout");
  };

  const handlePlaceOrderDirectly = async (
    confirmationId: string,
    extraApproval: boolean,
    payment?: { methodLabel: string; paymentRef: string }
  ) => {
    if (!token) throw new Error("Not authenticated.");
    setCartBusy(true);
    setGlobalError(null);
    try {
      const order = await api.placeOrder(
        token,
        confirmationId,
        extraApproval,
        payment
      );
      const updatedCart = await api.getCart(token);
      setCart(updatedCart);
      await loadOrders(token);
      setMessages((prev) => [
        ...prev,
        {
          id: `ord-${Date.now()}`,
          role: "assistant",
          content: `Order ${order.order_number} placed! Estimated delivery in ${order.eta_minutes} minutes.`,
          order,
        },
      ]);
      return order;
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not place order.";
      setGlobalError(msg);
      throw new Error(msg);
    } finally {
      setCartBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    try {
      await api.cancelOrder(token, orderId);
      await loadOrders(token);
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : "Could not cancel order."
      );
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-orange-50/40 text-sm text-slate-600">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (groupShareCode && (!token || !user)) {
    return (
      <div className="min-h-[100dvh] bg-[#fffbf7] p-3 sm:p-6">
        <div className="max-w-4xl mx-auto mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              Twiggy Genie — Shared Group Order
            </h1>
          </div>
          <a
            href="/"
            className="text-xs font-semibold text-orange-600 hover:underline shrink-0"
          >
            Sign in as Host
          </a>
        </div>
        <GroupOrderView
          token={null}
          userId={null}
          initialShareCode={groupShareCode}
          onProceedShareCheckout={handleStartCheckoutFromGroupShare}
        />
        {guestCheckout && (
          <div className="mt-6">
            <PaymentCheckoutView
              checkout={guestCheckout}
              onBack={() => setGuestCheckout(null)}
              onCompletePayment={async (paymentInfo) => {
                const res = await api.payGroupShare(guestCheckout.shareCode!, {
                  participant_id: guestCheckout.participantId!,
                  extra_approval: guestCheckout.extraApproval,
                  payment_method: paymentInfo.methodLabel,
                  payment_ref: paymentInfo.paymentRef,
                });
                return {
                  order_number: res.order_number,
                  eta_minutes: res.eta_minutes,
                };
              }}
              onGoToOrders={() => {
                setGuestCheckout(null);
              }}
            />
          </div>
        )}
      </div>
    );
  }

  if (!token || !user) {
    return <AuthView onAuth={handleAuth} />;
  }

  const cartItemCount =
    (multiCart?.restaurant_count ?? 0) > 1
      ? multiCart!.total_items
      : (cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0);

  return (
    <div className="h-[100dvh] flex flex-col bg-[#fffbf7] overflow-x-hidden">
      <header className="bg-white border-b border-orange-100 px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shadow-xs shrink-0">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-slate-900 leading-tight truncate">
              Twiggy Genie
            </h1>
            <p className="text-[11px] text-slate-500 truncate">
              {user.defaultAddress.city} ·{" "}
              <span className="uppercase font-semibold text-orange-600">
                {user.profile.diet}
              </span>
              {user.profile.allergens.length > 0 &&
                ` · No ${user.profile.allergens.join(", ")}`}
            </p>
          </div>
        </div>

        <nav className="hidden md:flex items-center gap-1 bg-orange-50/80 p-1 rounded-xl">
          {(
            [
              ["chat", "Genie Chat", MessageSquare],
              ["restaurants", "Restaurants", Store],
              ["dineout", "Dineout", UtensilsCrossed],
              ["orders", `Orders (${orders.length})`, Package],
              ["group", "Smart Circle", Users],
              ["mcp", "Connect MCP", Plug],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                tab === id
                  ? "bg-white text-orange-600 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCartOpen((v) => !v)}
            className={`relative px-2.5 sm:px-3 py-1.5 min-h-[36px] rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              cartItemCount > 0
                ? "bg-orange-500 border-orange-500 text-white shadow-2xs"
                : "bg-orange-50 border-orange-200 text-orange-700 hover:bg-orange-100"
            }`}
            title="Open Cart"
          >
            <ShoppingBag className="w-4 h-4" />
            <span className="hidden sm:inline">Cart</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[11px] font-bold ${
                cartItemCount > 0
                  ? "bg-white text-orange-600"
                  : "bg-orange-200/70 text-orange-800"
              }`}
            >
              {cartItemCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab("profile")}
            className={`px-2 sm:px-2.5 py-1.5 min-h-[36px] rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              tab === "profile"
                ? "bg-orange-500 border-orange-500 text-white"
                : "border-slate-200 hover:border-orange-300 text-slate-700"
            }`}
            title="Profile & Addresses"
          >
            <UserIcon
              className={`w-3.5 h-3.5 ${tab === "profile" ? "text-white" : "text-orange-500"}`}
            />
            <span className="hidden sm:inline">{user.user.name}</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-slate-200 hover:bg-red-50 hover:text-red-600 text-slate-500 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {globalError && (
        <div className="bg-red-50 border-b border-red-200 px-3 sm:px-4 py-2 text-xs text-red-700 flex items-center justify-between gap-2 shrink-0">
          <span className="min-w-0 break-words">{globalError}</span>
          <button
            type="button"
            onClick={() => setGlobalError(null)}
            className="font-bold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex">
        <main className="flex-1 min-w-0 p-2.5 sm:p-4 overflow-y-auto overflow-x-hidden">
          {tab === "chat" && (
            <div className="h-full max-w-4xl mx-auto">
              <ChatView
                messages={messages}
                sending={sendingChat}
                activeToolName={activeToolName}
                preferredLanguage={preferredLanguage}
                detectedLanguage={detectedLanguage}
                onChangeLanguage={(lang, locale) => {
                  setPreferredLanguage(lang);
                  setSpeechLocale(locale);
                  setDetectedLanguage(lang === "auto" ? null : lang);
                }}
                onTranscribeVoice={async (audioBase64, mimeType, languageHint) => {
                  const res = await api.transcribeVoice(token, {
                    audioBase64,
                    mimeType,
                    languageHint,
                  });
                  if (res.detectedLanguage) {
                    setDetectedLanguage(res.detectedLanguage);
                  }
                  return res;
                }}
                voiceReplies={voiceReplies}
                onToggleVoiceReplies={() => setVoiceReplies((v) => !v)}
                usualChips={usualChips}
                timePeriodLabel={timePeriodLabel}
                onSendMessage={handleSendMessage}
                onQuickAddDish={async (dishId) => {
                  try {
                    await handleAddToCart(dishId);
                  } catch (err) {
                    if (
                      err instanceof ApiError &&
                      err.code === "RESTAURANT_CONFLICT"
                    ) {
                      if (
                        window.confirm(
                          `${err.message}\n\nReplace cart with this restaurant?`
                        )
                      ) {
                        await handleAddToCart(dishId, true);
                      }
                    }
                  }
                }}
                onConfirmPreview={async (confirmationId, extraApproval) => {
                  handleStartCheckoutFromPreview(confirmationId, extraApproval);
                }}
                onCancelPreview={(msgId) => {
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === msgId ? { ...m, preview: null } : m
                    )
                  );
                }}
                onRepreview={handlePreviewFromUi}
                busyAction={cartBusy}
              />
            </div>
          )}

          {tab === "restaurants" && (
            <div className="max-w-5xl mx-auto">
              <RestaurantsView
                token={token}
                multiRestaurantMode={multiRestaurantMode}
                onToggleMultiRestaurant={setMultiRestaurantMode}
                onAddToCart={handleAddToCart}
                onAddToMultiCart={handleAddToMultiCart}
              />
            </div>
          )}

          {tab === "dineout" && <DineoutView token={token} />}

          {tab === "orders" && (
            <div className="max-w-4xl mx-auto">
              <OrdersView
                orders={orders}
                loading={ordersLoading}
                error={ordersError}
                onCancelOrder={handleCancelOrder}
                onRefresh={() => loadOrders(token)}
              />
            </div>
          )}

          {tab === "group" && (
            <GroupOrderView
              token={token}
              userId={user.user.id}
              initialShareCode={groupShareCode}
              onProceedToCheckout={handleStartCheckoutFromGroup}
              onProceedShareCheckout={handleStartCheckoutFromGroupShare}
            />
          )}

          {tab === "profile" && (
            <ProfileView
              token={token}
              user={user}
              onUpdated={setUser}
              onBack={() => setTab("chat")}
            />
          )}

          {tab === "checkout" && checkout && (
            <PaymentCheckoutView
              checkout={checkout}
              onBack={() =>
                setTab(
                  checkout.kind === "group" || checkout.kind === "group_share"
                    ? "group"
                    : checkout.kind === "multi"
                      ? "restaurants"
                      : "chat"
                )
              }
              onCompletePayment={async (paymentInfo) => {
                if (checkout.kind === "group" && checkout.shareCode) {
                  const placed = await api.confirmGroupOrder(
                    token,
                    checkout.shareCode,
                    checkout.extraApproval
                  );
                  await loadOrders(token);
                  return { order_number: placed.order_number };
                }
                if (
                  checkout.kind === "group_share" &&
                  checkout.shareCode &&
                  checkout.participantId
                ) {
                  const res = await api.payGroupShare(checkout.shareCode, {
                    participant_id: checkout.participantId,
                    extra_approval: checkout.extraApproval,
                    payment_method: paymentInfo.methodLabel,
                    payment_ref: paymentInfo.paymentRef,
                  });
                  await loadOrders(token);
                  return {
                    order_number: res.order_number,
                    eta_minutes: res.eta_minutes,
                  };
                }
                if (checkout.kind === "multi") {
                  const res = await api.placeMultiOrders(token, {
                    extra_approval: checkout.extraApproval,
                    payment_method: paymentInfo.methodLabel,
                    payment_ref: paymentInfo.paymentRef,
                  });
                  await refreshCarts(token);
                  await loadOrders(token);
                  return {
                    order_number: res.orders
                      .map((o) => o.order_number)
                      .join(", "),
                    eta_minutes: Math.max(
                      ...res.orders.map((o) => o.eta_minutes)
                    ),
                  };
                }
                const placed = await handlePlaceOrderDirectly(
                  checkout.confirmationId!,
                  checkout.extraApproval,
                  paymentInfo
                );
                await refreshCarts(token).catch(() => {});
                return {
                  order_number: placed.order_number,
                  eta_minutes: placed.eta_minutes,
                };
              }}
              onGoToOrders={() => {
                setCheckout(null);
                setTab("orders");
              }}
            />
          )}

          {tab === "mcp" && (
            <div className="max-w-4xl mx-auto">
              <ConnectMcpView token={token} />
            </div>
          )}
        </main>

      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden grid grid-cols-6 bg-white border-t border-orange-100 px-1 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] shrink-0 shadow-[0_-2px_10px_rgba(15,23,42,0.04)]"
      >
        {(
          [
            ["chat", "Chat", MessageSquare],
            ["restaurants", "Browse", Store],
            ["dineout", "Dineout", UtensilsCrossed],
            ["orders", "Orders", Package],
            ["group", "Circle", Users],
            ["mcp", "MCP", Plug],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl text-[10px] font-semibold transition cursor-pointer ${
              tab === id
                ? "bg-orange-50 text-orange-600"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <span className="relative">
              <Icon className="w-4 h-4" />
              {id === "orders" && orders.length > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] px-1 rounded-full bg-orange-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                  {orders.length}
                </span>
              )}
            </span>
            <span className="truncate max-w-full">{label}</span>
          </button>
        ))}
      </nav>

      {/* Slide-over Live Cart Drawer (closed until items added or Cart icon clicked) */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-2xs flex justify-end"
          onClick={() => setCartOpen(false)}
        >
          <div
            className="w-full sm:w-96 max-w-[100vw] h-full shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <CartPanel
              cart={cart}
              multiCart={multiCart}
              loading={cartBusy}
              onUpdateQty={handleUpdateCartQty}
              onUpdateMultiQty={handleUpdateMultiQty}
              onClear={handleClearCart}
              onPreview={async () => {
                await handlePreviewFromUi();
              }}
              onCheckoutMulti={handleStartCheckoutMulti}
              onCloseMobile={() => setCartOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
