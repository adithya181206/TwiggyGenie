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
import { GroupOrderView, type GroupState } from "./components/GroupOrderView.tsx";
import { OrdersView } from "./components/OrdersView.tsx";
import {
  PaymentCheckoutView,
  type CheckoutPayload,
} from "./components/PaymentCheckoutView.tsx";
import { ProfileModal } from "./components/ProfileModal.tsx";
import { RestaurantsView } from "./components/RestaurantsView.tsx";
import { api, ApiError, getApiUrl, streamGenieChat } from "./lib/api.ts";
import type {
  CartView,
  ChatMessageItem,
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
  const [profileOpen, setProfileOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const [cart, setCart] = useState<CartView | null>(null);
  const [cartBusy, setCartBusy] = useState(false);

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [sendingChat, setSendingChat] = useState(false);
  const [activeToolName, setActiveToolName] = useState<string | null>(null);
  const [hinglishMode, setHinglishMode] = useState(false);
  const [voiceReplies, setVoiceReplies] = useState(false);
  const [usualChips, setUsualChips] = useState<string[]>([]);
  const [timePeriodLabel, setTimePeriodLabel] = useState("via /mcp");
  const [checkout, setCheckout] = useState<CheckoutPayload | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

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
        const [u, c, o, us, ts] = await Promise.all([
          api.getProfile(token),
          api.getCart(token),
          api.listOrders(token),
          api.getUsualOrders(token).catch(() => ({ usuals: [] })),
          api.getTimeSuggestions(token).catch(() => ({ period: "meal", suggestions: [] })),
        ]);
        if (!cancelled) {
          setUser(u);
          setCart(c);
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
    void api.getCart(newToken).then(setCart).catch(() => {});
    void loadOrders(newToken);
  };

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setMessages([]);
  };

  const handleSendMessage = async (text: string) => {
    if (!token || sendingChat) return;
    setGlobalError(null);
    const userMsgId = `user-${Date.now()}`;
    const assistantMsgId = `asst-${Date.now()}`;

    const historyPayload = messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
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
          hinglishMode,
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
              } else if (nextCart.items.length === 0) {
                setCartOpen(false);
              }
              return nextCart;
            });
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
            if (voiceReplies && "speechSynthesis" in window && result.reply) {
              window.speechSynthesis.cancel();
              const utter = new SpeechSynthesisUtterance(result.reply.slice(0, 260));
              utter.lang = "en-IN";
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
      if (updated.items.length === 0) {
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
      const cleared = await api.clearCart(token);
      setCart(cleared);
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
      <div className="min-h-screen bg-[#fffbf7] p-4 sm:p-6">
        <div className="max-w-4xl mx-auto mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-orange-500 text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <h1 className="text-base font-bold text-slate-900">
              Twiggy Genie — Shared Group Order
            </h1>
          </div>
          <a
            href="/"
            className="text-xs font-semibold text-orange-600 hover:underline"
          >
            Sign in as Host
          </a>
        </div>
        <GroupOrderView
          token={null}
          userId={null}
          initialShareCode={groupShareCode}
        />
      </div>
    );
  }

  if (!token || !user) {
    return <AuthView onAuth={handleAuth} />;
  }

  const cartItemCount =
    cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;

  return (
    <div className="h-screen flex flex-col bg-[#fffbf7]">
      <header className="bg-white border-b border-orange-100 px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shadow-xs">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900 leading-tight">
              Twiggy Genie
            </h1>
            <p className="text-[11px] text-slate-500">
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

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCartOpen((v) => !v)}
            className={`relative px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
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
            onClick={() => setProfileOpen(true)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:border-orange-300 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <UserIcon className="w-3.5 h-3.5 text-orange-500" />
            <span className="hidden sm:inline">{user.user.name}</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="p-2 rounded-xl border border-slate-200 hover:bg-red-50 hover:text-red-600 text-slate-500 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Nav */}
      <div className="md:hidden flex items-center justify-around bg-white border-b border-orange-100 py-1.5 px-2 shrink-0">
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
            className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 ${
              tab === id ? "bg-orange-100 text-orange-700" : "text-slate-600"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {globalError && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 text-xs text-red-700 flex items-center justify-between">
          <span>{globalError}</span>
          <button
            type="button"
            onClick={() => setGlobalError(null)}
            className="font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex">
        <main className="flex-1 min-w-0 p-3 sm:p-4 overflow-y-auto">
          {tab === "chat" && (
            <div className="h-full max-w-4xl mx-auto">
              <ChatView
                messages={messages}
                sending={sendingChat}
                activeToolName={activeToolName}
                hinglishMode={hinglishMode}
                onToggleHinglish={() => setHinglishMode((v) => !v)}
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
              <RestaurantsView token={token} onAddToCart={handleAddToCart} />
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
            />
          )}

          {tab === "checkout" && checkout && (
            <PaymentCheckoutView
              checkout={checkout}
              onBack={() =>
                setTab(checkout.kind === "group" ? "group" : "chat")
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
                const placed = await handlePlaceOrderDirectly(
                  checkout.confirmationId!,
                  checkout.extraApproval,
                  paymentInfo
                );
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

      {/* Slide-over Live Cart Drawer (closed until items added or Cart icon clicked) */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-2xs flex justify-end"
          onClick={() => setCartOpen(false)}
        >
          <div
            className="w-80 sm:w-96 max-w-full h-full shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <CartPanel
              cart={cart}
              loading={cartBusy}
              onUpdateQty={handleUpdateCartQty}
              onClear={handleClearCart}
              onPreview={async () => {
                await handlePreviewFromUi();
              }}
              onCloseMobile={() => setCartOpen(false)}
            />
          </div>
        </div>
      )}

      {profileOpen && (
        <ProfileModal
          token={token}
          user={user}
          onClose={() => setProfileOpen(false)}
          onUpdated={setUser}
        />
      )}
    </div>
  );
}
