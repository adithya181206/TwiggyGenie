import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Flame,
  Mic,
  MicOff,
  Plus,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import type {
  ChatMessageItem,
  DishSummary,
  OrderPreview,
  OrderView,
  ToolTraceEntry,
} from "../types.ts";
import { ConfirmationCard } from "./ConfirmationCard.tsx";

function extractDishesFromTrace(trace: ToolTraceEntry[]): DishSummary[] {
  const seen = new Map<string, DishSummary>();
  for (const entry of trace) {
    if (entry.isError || !entry.result || typeof entry.result !== "object") {
      continue;
    }
    const r = entry.result as Record<string, unknown>;
    if (Array.isArray(r.restaurants)) {
      for (const rest of r.restaurants as Array<{
        matching_dishes?: DishSummary[];
      }>) {
        if (Array.isArray(rest.matching_dishes)) {
          for (const d of rest.matching_dishes.slice(0, 3)) {
            if (!seen.has(d.id)) seen.set(d.id, d);
          }
        }
      }
    }
    if (Array.isArray(r.dishes)) {
      for (const d of (r.dishes as DishSummary[]).slice(0, 6)) {
        if (d.safe !== false && !seen.has(d.id)) seen.set(d.id, d);
      }
    }
  }
  return [...seen.values()].slice(0, 6);
}

function ToolTraceAccordion({ trace }: { trace: ToolTraceEntry[] }) {
  const [open, setOpen] = useState(false);
  if (trace.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 text-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between text-slate-700 font-semibold hover:bg-slate-100/80 cursor-pointer"
      >
        <span className="flex items-center gap-1.5">
          <Wrench className="w-3.5 h-3.5 text-orange-500" />
          MCP Tool Calls ({trace.length})
        </span>
        {open ? (
          <ChevronDown className="w-4 h-4 text-slate-400" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-400" />
        )}
      </button>
      {open && (
        <div className="divide-y divide-slate-200 border-t border-slate-200 bg-white">
          {trace.map((t) => (
            <div key={t.id} className="p-2.5 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-orange-700">
                  {t.name}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                    t.isError
                      ? "bg-red-100 text-red-700"
                      : "bg-emerald-100 text-emerald-700"
                  }`}
                >
                  {t.isError ? "error" : "ok"} · {t.latencyMs}ms
                </span>
              </div>
              <pre className="text-[11px] bg-slate-50 rounded p-1.5 overflow-x-auto text-slate-700">
                args: {JSON.stringify(t.arguments)}
              </pre>
              <pre className="text-[11px] bg-slate-50 rounded p-1.5 overflow-x-auto max-h-40 text-slate-600">
                {JSON.stringify(t.result, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const SUGGESTED_PROMPTS = [
  "Order something spicy under ₹300 arriving in 30 mins",
  "Show me safe desserts under ₹150",
  "What is in my cart?",
  "Light dinner options",
];

const CHAT_LANGUAGES = [
  { code: "auto", label: "Auto (Any Language)", speech: "en-IN" },
  { code: "English", label: "English", speech: "en-IN" },
  { code: "Hindi / Hinglish", label: "हिंदी / Hinglish", speech: "hi-IN" },
  { code: "Telugu", label: "తెలుగు (Telugu)", speech: "te-IN" },
  { code: "Tamil", label: "தமிழ் (Tamil)", speech: "ta-IN" },
  { code: "Kannada", label: "ಕನ್ನಡ (Kannada)", speech: "kn-IN" },
  { code: "Malayalam", label: "മലയാളം (Malayalam)", speech: "ml-IN" },
  { code: "Marathi", label: "मराठी (Marathi)", speech: "mr-IN" },
  { code: "Bengali", label: "বাংলা (Bengali)", speech: "bn-IN" },
  { code: "Gujarati", label: "ગુજરાતી (Gujarati)", speech: "gu-IN" },
  { code: "Spanish", label: "Español", speech: "es-ES" },
  { code: "French", label: "Français", speech: "fr-FR" },
] as const;

export function ChatView({
  messages,
  sending,
  activeToolName,
  preferredLanguage,
  onChangeLanguage,
  voiceReplies,
  onToggleVoiceReplies,
  usualChips,
  timePeriodLabel,
  onSendMessage,
  onQuickAddDish,
  onConfirmPreview,
  onCancelPreview,
  onRepreview,
  busyAction,
}: {
  messages: ChatMessageItem[];
  sending: boolean;
  activeToolName: string | null;
  preferredLanguage: string;
  onChangeLanguage: (lang: string, speechLocale: string) => void;
  voiceReplies: boolean;
  onToggleVoiceReplies: () => void;
  usualChips: string[];
  timePeriodLabel: string;
  onSendMessage: (text: string) => Promise<void>;
  onQuickAddDish: (dishId: string) => Promise<void>;
  onConfirmPreview: (
    confirmationId: string,
    extraApproval: boolean
  ) => Promise<void>;
  onCancelPreview: (msgId: string) => void;
  onRepreview: () => Promise<OrderPreview | null>;
  busyAction: boolean;
}) {
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const currentLangMeta =
    CHAT_LANGUAGES.find((l) => l.code === preferredLanguage) ??
    CHAT_LANGUAGES[0];

  const handleVoiceInput = () => {
    const SR =
      (window as unknown as { SpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;
    if (!SR) {
      alert("Voice input requires a browser supporting Web Speech API (Chrome/Edge).");
      return;
    }
    const recognition = new SR() as {
      lang: string;
      interimResults: boolean;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    recognition.lang = currentLangMeta.speech;
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput(transcript);
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput("");
    await onSendMessage(trimmed);
  };

  const dynamicPrompts = [
    ...usualChips,
    ...SUGGESTED_PROMPTS,
  ].slice(0, 6);

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-orange-100 shadow-xs overflow-hidden">
      <div className="px-4 py-3 border-b border-orange-100 bg-orange-50/40 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-orange-500" />
          <span className="text-sm font-bold text-slate-900">
            Genie Ordering Assistant
          </span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 font-semibold">
            {timePeriodLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleVoiceReplies}
            className={`text-xs font-semibold px-2.5 py-1 rounded-full border flex items-center gap-1 transition cursor-pointer ${
              voiceReplies
                ? "bg-orange-500 text-white border-orange-500"
                : "bg-white text-slate-600 border-slate-200 hover:border-orange-300"
            }`}
            title="Speak Genie replies aloud"
          >
            {voiceReplies ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            Voice
          </button>
          <select
            value={preferredLanguage}
            onChange={(e) => {
              const found = CHAT_LANGUAGES.find((l) => l.code === e.target.value);
              onChangeLanguage(
                e.target.value,
                found?.speech ?? "en-IN"
              );
            }}
            className="text-xs font-semibold px-2.5 py-1 rounded-full border border-slate-200 bg-white text-slate-700 hover:border-orange-300 cursor-pointer"
            title="Chat & Voice Language"
          >
            {CHAT_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-8">
            <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center mb-3">
              <Sparkles className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              Ask Twiggy Genie what you’re craving
            </h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Every search, cart edit, and order goes through your authenticated
              MCP tools with diet and allergen guardrails enforced.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {dynamicPrompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void onSendMessage(p)}
                  className="text-xs px-3 py-1.5 rounded-full bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 transition cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => {
            if (m.role === "system") {
              return (
                <div
                  key={m.id}
                  className="mx-auto max-w-lg text-center text-xs bg-orange-50 border border-orange-200 text-orange-800 rounded-full px-3.5 py-1.5 font-medium"
                >
                  {m.content}
                </div>
              );
            }

            if (m.role === "user") {
              return (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-xs bg-orange-500 text-white px-4 py-2.5 text-sm shadow-xs">
                    {m.content}
                  </div>
                </div>
              );
            }

            const dishes = m.dishes ?? extractDishesFromTrace(m.toolTrace ?? []);
            const order = m.order as OrderView | null | undefined;

            return (
              <div key={m.id} className="flex justify-start">
                <div className="max-w-[92%] sm:max-w-[82%] space-y-2.5">
                  {m.toolTrace && m.toolTrace.length > 0 && (
                    <ToolTraceAccordion trace={m.toolTrace} />
                  )}

                  <div className="rounded-2xl rounded-tl-xs bg-slate-50 border border-slate-200 px-4 py-3 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                    {m.content || (m.streaming ? "Thinking..." : "")}
                  </div>

                  {dishes.length > 0 && !m.preview && !order && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {dishes.map((d) => (
                        <div
                          key={d.id}
                          className="rounded-xl border border-orange-100 bg-white p-3 flex items-center justify-between gap-2 shadow-2xs"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {d.name}
                            </p>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                              <span>₹{d.price}</span>
                              <span>·</span>
                              <span>{d.eta_minutes}m</span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-0.5">
                                <Flame className="w-3 h-3 text-orange-500" />
                                {d.spice_level}
                              </span>
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void onQuickAddDish(d.id)}
                            className="shrink-0 p-1.5 rounded-lg bg-orange-50 hover:bg-orange-500 hover:text-white text-orange-600 border border-orange-200 transition cursor-pointer"
                            title="Add to cart"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {m.preview && (
                    <ConfirmationCard
                      preview={m.preview}
                      onConfirm={onConfirmPreview}
                      onCancel={() => onCancelPreview(m.id)}
                      onRepreview={async () => {
                        await onRepreview();
                      }}
                      busy={busyAction}
                    />
                  )}

                  {order && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                      <p className="font-bold">
                        Order {order.order_number} · {order.status}
                      </p>
                      <p>
                        {order.restaurant.name} · ₹{order.total} · ETA{" "}
                        {order.eta_minutes} mins
                      </p>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && activeToolName && (
          <div className="text-xs text-orange-600 font-medium flex items-center gap-1.5 animate-pulse">
            <Wrench className="w-3.5 h-3.5" />
            Calling MCP tool: <span className="font-mono">{activeToolName}</span>...
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-orange-100 bg-white flex items-center gap-2"
      >
        <button
          type="button"
          onClick={handleVoiceInput}
          disabled={sending}
          className={`p-2.5 rounded-xl border transition cursor-pointer ${
            listening
              ? "bg-red-500 text-white border-red-500 animate-pulse"
              : "bg-orange-50 text-orange-600 border-orange-200 hover:bg-orange-100"
          }`}
          title="Speak your order"
        >
          {listening ? (
            <MicOff className="w-4 h-4" />
          ) : (
            <Mic className="w-4 h-4" />
          )}
        </button>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          placeholder="Ask Genie in any language (English, हिंदी, తెలుగు, தமிழ், Hinglish...) to order safely"
          className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:bg-slate-50"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5 transition cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
