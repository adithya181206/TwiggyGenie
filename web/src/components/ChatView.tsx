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
  { code: "Tenglish", label: "Tenglish (Telugu + Eng)", speech: "en-IN" },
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

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (ev: {
    resultIndex?: number;
    results: ArrayLike<
      ArrayLike<{ transcript: string }> & { isFinal?: boolean }
    >;
  }) => void;
  onerror: (ev?: { error?: string }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
};

function cancelSpeechOutput() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

const WAKE_WORD_REGEX =
  /\b(?:hello|helo|hlo|hey|hi)\s+(?:g[ei]+n+[iey]+|j[ei]+n+[iey]+|z[ei]+n+[iey]+|g[ei]+n+e|jeanie)\b/i;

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
  const [wakeMode, setWakeMode] = useState(false);
  const [wakeCapturing, setWakeCapturing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [pendingVoiceCmd, setPendingVoiceCmd] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const manualRecRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeSilenceTimerRef = useRef<number | null>(null);
  const wakeCaptureTimeoutRef = useRef<number | null>(null);
  const ttsSpeakingRef = useRef(false);
  const onSendRef = useRef(onSendMessage);
  onSendRef.current = onSendMessage;
  const sendingRef = useRef(sending);
  sendingRef.current = sending;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  // Flush any queued voice command as soon as Genie finishes the active turn
  useEffect(() => {
    if (!sending && pendingVoiceCmd) {
      const nextCmd = pendingVoiceCmd;
      setPendingVoiceCmd(null);
      cancelSpeechOutput();
      void onSendRef.current(nextCmd);
    }
  }, [sending, pendingVoiceCmd]);

  const currentLangMeta =
    CHAT_LANGUAGES.find((l) => l.code === preferredLanguage) ??
    CHAT_LANGUAGES[0];

  useEffect(() => {
    const onTtsStart = () => {
      ttsSpeakingRef.current = true;
    };
    const onTtsEnd = () => {
      ttsSpeakingRef.current = false;
    };
    window.addEventListener("twiggy-tts-start", onTtsStart);
    window.addEventListener("twiggy-tts-end", onTtsEnd);
    return () => {
      window.removeEventListener("twiggy-tts-start", onTtsStart);
      window.removeEventListener("twiggy-tts-end", onTtsEnd);
    };
  }, []);

  // Continuous "Hello Genie" wake-word listener when enabled
  useEffect(() => {
    if (!wakeMode) {
      if (wakeSilenceTimerRef.current) {
        window.clearTimeout(wakeSilenceTimerRef.current);
        wakeSilenceTimerRef.current = null;
      }
      if (wakeCaptureTimeoutRef.current) {
        window.clearTimeout(wakeCaptureTimeoutRef.current);
        wakeCaptureTimeoutRef.current = null;
      }
      setWakeCapturing(false);
      try {
        wakeRecRef.current?.stop();
      } catch {
        // ignore stop errors
      }
      wakeRecRef.current = null;
      return;
    }

    const SR =
      (window as unknown as { SpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;
    if (!SR) {
      setVoiceError(
        'Hands-free "Hello Genie" requires Chrome or Edge Web Speech API.'
      );
      setWakeMode(false);
      return;
    }

    setVoiceError(null);
    let cancelled = false;
    let activeCapture = false;
    let lastCommand = "";
    let processedIndex = 0;

    const clearTimers = () => {
      if (wakeSilenceTimerRef.current) {
        window.clearTimeout(wakeSilenceTimerRef.current);
        wakeSilenceTimerRef.current = null;
      }
      if (wakeCaptureTimeoutRef.current) {
        window.clearTimeout(wakeCaptureTimeoutRef.current);
        wakeCaptureTimeoutRef.current = null;
      }
    };

    const resetCapture = () => {
      clearTimers();
      activeCapture = false;
      lastCommand = "";
      setWakeCapturing(false);
    };

    const dispatchCapturedCommand = (cmd: string) => {
      const cleaned = cmd.trim();
      resetCapture();
      if (!cleaned) return;
      cancelSpeechOutput();
      setInput("");
      if (sendingRef.current) {
        setPendingVoiceCmd(cleaned);
      } else {
        void onSendRef.current(cleaned);
      }
    };

    const armInactivityTimeout = () => {
      if (wakeCaptureTimeoutRef.current) {
        window.clearTimeout(wakeCaptureTimeoutRef.current);
      }
      wakeCaptureTimeoutRef.current = window.setTimeout(() => {
        if (activeCapture && !lastCommand.trim()) {
          resetCapture();
        }
      }, 10000);
    };

    const startWakeRec = () => {
      if (cancelled) return;
      const rec = new SR() as SpeechRecognitionLike;
      rec.lang = currentLangMeta.speech;
      rec.continuous = true;
      rec.interimResults = true;
      processedIndex = 0;
      let restartDelay = 250;

      rec.onresult = (ev) => {
        let transcript = "";
        for (let i = processedIndex; i < ev.results.length; i++) {
          transcript += " " + (ev.results[i]?.[0]?.transcript ?? "");
        }
        transcript = transcript.trim();
        if (!transcript) return;

        // Even if TTS is currently speaking, check the full buffer for "Hello Genie" barge-in
        if (!activeCapture) {
          const match = WAKE_WORD_REGEX.exec(transcript);
          if (!match) {
            // Keep result cursor moving so stale non-wake noise never accumulates across minutes
            if (
              ev.results.length > 0 &&
              ev.results[ev.results.length - 1]?.isFinal &&
              !ttsSpeakingRef.current
            ) {
              // Keep at least the last finalized chunk in case "Hello" and "Genie" split across two results
              processedIndex = Math.max(0, ev.results.length - 1);
            }
            return;
          }

          cancelSpeechOutput();
          activeCapture = true;
          setWakeCapturing(true);
          armInactivityTimeout();

          const afterWake = transcript
            .slice(match.index + match[0].length)
            .replace(/^[\s,.:;!?-]+/, "");
          lastCommand = afterWake;
          setInput(afterWake);
        } else {
          // If wake word is repeated mid-stream, take everything after the latest match
          const allMatches = [...transcript.matchAll(new RegExp(WAKE_WORD_REGEX.source, "gi"))];
          const lastMatch = allMatches[allMatches.length - 1];
          const cmd = lastMatch && lastMatch.index !== undefined
            ? transcript
                .slice(lastMatch.index + lastMatch[0].length)
                .replace(/^[\s,.:;!?-]+/, "")
            : transcript;
          lastCommand = cmd;
          setInput(cmd);
        }

        if (activeCapture && lastCommand.trim()) {
          if (wakeSilenceTimerRef.current) {
            window.clearTimeout(wakeSilenceTimerRef.current);
          }
          const latestChunk = ev.results[ev.results.length - 1];
          const delay = latestChunk?.isFinal ? 850 : 1450;
          wakeSilenceTimerRef.current = window.setTimeout(() => {
            processedIndex = ev.results.length;
            dispatchCapturedCommand(lastCommand);
          }, delay);
        }
      };

      rec.onerror = (ev) => {
        const errCode = ev?.error;
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          setVoiceError(
            "Microphone access blocked. Allow microphone permission in your browser to use voice commands."
          );
          cancelled = true;
          setWakeMode(false);
          return;
        }
        if (errCode === "network" || errCode === "aborted") {
          restartDelay = 500;
        }
      };

      rec.onend = () => {
        if (cancelled || wakeRecRef.current !== rec) return;
        if (activeCapture && lastCommand.trim()) {
          dispatchCapturedCommand(lastCommand);
        }
        window.setTimeout(() => {
          if (!cancelled) startWakeRec();
        }, restartDelay);
      };

      wakeRecRef.current = rec;
      try {
        rec.start();
      } catch {
        window.setTimeout(() => {
          if (!cancelled && wakeRecRef.current === rec) startWakeRec();
        }, 400);
      }
    };

    startWakeRec();

    return () => {
      cancelled = true;
      clearTimers();
      const active = wakeRecRef.current;
      wakeRecRef.current = null;
      try {
        active?.stop();
      } catch {
        // ignore stop errors
      }
      setWakeCapturing(false);
    };
  }, [wakeMode, currentLangMeta.speech]);

  const handleVoiceInput = () => {
    // Always stop ongoing Genie voice output when Mic is toggled
    cancelSpeechOutput();
    setVoiceError(null);

    if (listening) {
      try {
        manualRecRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const SR =
      (window as unknown as { SpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;
    if (!SR) {
      setVoiceError("Voice input requires Chrome or Edge Web Speech API.");
      return;
    }

    if (wakeMode) {
      setWakeMode(false);
    }

    const recognition = new SR() as SpeechRecognitionLike;
    recognition.lang = currentLangMeta.speech;
    recognition.continuous = false;
    recognition.interimResults = true;
    manualRecRef.current = recognition;
    setListening(true);

    let captured = "";
    let sent = false;
    const submitCaptured = () => {
      if (sent) return;
      const finalCmd = captured.replace(WAKE_WORD_REGEX, "").trim();
      if (finalCmd) {
        sent = true;
        cancelSpeechOutput();
        setInput("");
        if (sendingRef.current) {
          setPendingVoiceCmd(finalCmd);
        } else {
          void onSendRef.current(finalCmd);
        }
      }
    };

    recognition.onresult = (ev) => {
      let full = "";
      for (let i = 0; i < ev.results.length; i++) {
        full += " " + (ev.results[i]?.[0]?.transcript ?? "");
      }
      captured = full.trim();
      setInput(captured.replace(WAKE_WORD_REGEX, "").trim());
      const last = ev.results[ev.results.length - 1];
      if (last?.isFinal && captured.trim()) {
        try {
          recognition.stop();
        } catch {
          // ignore
        }
        submitCaptured();
      }
    };
    recognition.onerror = (ev) => {
      setListening(false);
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
        setVoiceError(
          "Microphone access blocked. Allow microphone permission in browser settings."
        );
      }
    };
    recognition.onend = () => {
      setListening(false);
      submitCaptured();
    };
    recognition.start();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    cancelSpeechOutput();
    setInput("");
    await onSendMessage(trimmed);
  };

  const dynamicPrompts = [
    ...usualChips,
    ...SUGGESTED_PROMPTS,
  ].slice(0, 6);

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-orange-100 shadow-xs overflow-hidden">
      <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-orange-100 bg-orange-50/40 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-orange-500 shrink-0" />
          <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
            Genie Ordering Assistant
          </span>
          <span className="text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 font-semibold shrink-0">
            {timePeriodLabel}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              cancelSpeechOutput();
              setWakeMode((v) => !v);
            }}
            className={`text-[11px] sm:text-xs font-semibold px-2.5 py-1.5 sm:py-1 rounded-full border flex items-center gap-1 transition cursor-pointer ${
              wakeMode
                ? wakeCapturing
                  ? "bg-emerald-600 text-white border-emerald-600 animate-pulse"
                  : "bg-orange-500 text-white border-orange-500"
                : "bg-white text-slate-600 border-slate-200 hover:border-orange-300"
            }`}
            title='Hands-free mode: say "Hello Genie" followed by your command'
          >
            <Mic className="w-3.5 h-3.5" />
            {wakeMode
              ? wakeCapturing
                ? "Listening..."
                : '"Hello Genie": ON'
              : '"Hello Genie"'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (voiceReplies) {
                cancelSpeechOutput();
              }
              onToggleVoiceReplies();
            }}
            className={`text-[11px] sm:text-xs font-semibold px-2.5 py-1.5 sm:py-1 rounded-full border flex items-center gap-1 transition cursor-pointer ${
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
            className="text-[11px] sm:text-xs font-semibold px-2.5 py-1.5 sm:py-1 rounded-full border border-slate-200 bg-white text-slate-700 hover:border-orange-300 cursor-pointer min-w-0 max-w-[165px] sm:max-w-none flex-1 sm:flex-initial"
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

      <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 space-y-3 sm:space-y-4">
        {messages.length === 0 ? (
          <div className="min-h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-4 sm:py-8 px-1">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center mb-3">
              <Sparkles className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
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
                  className="text-xs px-3 py-1.5 rounded-full bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 transition cursor-pointer leading-snug"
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
                  className="mx-auto max-w-lg text-center text-xs bg-orange-50 border border-orange-200 text-orange-800 rounded-2xl sm:rounded-full px-3.5 py-1.5 font-medium break-words"
                >
                  {m.content}
                </div>
              );
            }

            if (m.role === "user") {
              return (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[88%] sm:max-w-[75%] rounded-2xl rounded-tr-xs bg-orange-500 text-white px-3.5 sm:px-4 py-2 sm:py-2.5 text-sm shadow-xs break-words">
                    {m.content}
                  </div>
                </div>
              );
            }

            const dishes = m.dishes ?? extractDishesFromTrace(m.toolTrace ?? []);
            const order = m.order as OrderView | null | undefined;

            return (
              <div key={m.id} className="flex justify-start">
                <div className="max-w-[95%] sm:max-w-[82%] min-w-0 space-y-2.5">
                  {m.toolTrace && m.toolTrace.length > 0 && (
                    <ToolTraceAccordion trace={m.toolTrace} />
                  )}

                  <div className="rounded-2xl rounded-tl-xs bg-slate-50 border border-slate-200 px-3.5 sm:px-4 py-2.5 sm:py-3 text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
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
                            className="shrink-0 p-2 rounded-lg bg-orange-50 hover:bg-orange-500 hover:text-white text-orange-600 border border-orange-200 transition cursor-pointer"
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

      {(wakeMode || listening || voiceError || pendingVoiceCmd) && (
        <div
          className={`px-3 sm:px-4 py-1.5 text-xs font-medium flex flex-wrap items-center justify-between gap-2 border-t ${
            voiceError
              ? "bg-red-50 border-red-200 text-red-700"
              : wakeCapturing || listening
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-orange-50/70 border-orange-100 text-orange-800"
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                voiceError
                  ? "bg-red-500"
                  : wakeCapturing || listening
                    ? "bg-emerald-500 animate-ping"
                    : "bg-orange-500 animate-pulse"
              }`}
            />
            <span className="break-words">
              {voiceError
                ? voiceError
                : pendingVoiceCmd
                  ? `Queued command: "${pendingVoiceCmd}"`
                  : listening
                    ? "Mic active — speak your command now (auto-sends when done)"
                    : wakeCapturing
                      ? 'Heard "Hello Genie" — listening for your full command...'
                      : 'Hands-free ready — say "Hello Genie" followed by your command'}
            </span>
          </span>
          {voiceError && (
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="underline font-bold cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-2.5 sm:p-3 border-t border-orange-100 bg-white flex items-center gap-1.5 sm:gap-2"
      >
        <button
          type="button"
          onClick={handleVoiceInput}
          disabled={sending}
          className={`p-2.5 rounded-xl border transition cursor-pointer shrink-0 ${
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
          placeholder={
            wakeCapturing
              ? 'Heard "Hello Genie" — speak now...'
              : 'Ask Genie or say "Hello Genie"...'
          }
          className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 sm:px-3.5 py-2 sm:py-2.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:bg-slate-50"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-3.5 sm:px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5 transition cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
