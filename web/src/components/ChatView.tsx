import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  MapPin,
  Mic,
  MicOff,
  Plus,
  Send,
  Sparkles,
  Star,
  Store,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { detectTextLanguageAndLocale } from "../lib/language.ts";
import type {
  ChatMessageItem,
  DishSummary,
  OrderPreview,
  OrderView,
  RestaurantSummary,
  ToolTraceEntry,
} from "../types.ts";
import { ConfirmationCard } from "./ConfirmationCard.tsx";

const GENERIC_BROWSE_QUERY_REGEX =
  /^(?:nearby|near|restaurants?|hotels?|display|show|list|find|open|all|best|top|available|\s)+$/i;

const USER_DISH_INTENT_REGEX =
  /\b(menu|dish|dishes|eat|food|meal|order|biryani|pizza|burger|dessert|sweet|curry|dosa|idli|rice|noodles|pasta|spicy|jain|veg|nonveg|under\s*[₹rs]*\d+|thali|snacks?|breakfast|lunch|dinner)\b/i;

function hasSpecificDishSearchArgs(args: Record<string, unknown> | undefined): boolean {
  if (!args) return false;
  if (
    args.cuisine ||
    args.max_price !== undefined ||
    args.min_spice !== undefined ||
    args.max_spice !== undefined ||
    args.veg_type ||
    args.jain
  ) {
    return true;
  }
  if (typeof args.query === "string" && args.query.trim().length > 0) {
    return !GENERIC_BROWSE_QUERY_REGEX.test(args.query.trim());
  }
  return false;
}

function extractDishesFromTrace(
  trace: ToolTraceEntry[],
  userPrompt = ""
): DishSummary[] {
  const seen = new Map<string, DishSummary>();
  const hasMenuCall = trace.some((e) => !e.isError && e.name === "get_menu");
  const userAskedForDishes = USER_DISH_INTENT_REGEX.test(userPrompt);

  for (const entry of trace) {
    if (entry.isError || !entry.result || typeof entry.result !== "object") {
      continue;
    }
    const r = entry.result as Record<string, unknown>;
    if (entry.name === "get_menu" && Array.isArray(r.dishes)) {
      for (const d of (r.dishes as DishSummary[]).slice(0, 8)) {
        if (d.safe !== false && !seen.has(d.id)) seen.set(d.id, d);
      }
      continue;
    }
    if (entry.name === "search_restaurants" && Array.isArray(r.restaurants)) {
      const specificDishSearch =
        hasMenuCall || hasSpecificDishSearchArgs(entry.arguments) || userAskedForDishes;
      if (!specificDishSearch) {
        // User only asked to display/list nearby restaurants — do NOT inject random menu items!
        continue;
      }
      for (const rest of r.restaurants as Array<{
        matching_dishes?: DishSummary[];
      }>) {
        if (Array.isArray(rest.matching_dishes)) {
          for (const d of rest.matching_dishes.slice(0, 3)) {
            if (!seen.has(d.id)) seen.set(d.id, d);
          }
        }
      }
    } else if (Array.isArray(r.dishes) && (hasMenuCall || userAskedForDishes)) {
      for (const d of (r.dishes as DishSummary[]).slice(0, 6)) {
        if (d.safe !== false && !seen.has(d.id)) seen.set(d.id, d);
      }
    }
  }
  return [...seen.values()].slice(0, 6);
}

function extractRestaurantsFromTrace(
  trace: ToolTraceEntry[],
  hasDishCards: boolean
): RestaurantSummary[] {
  if (hasDishCards) return [];
  const seen = new Map<string, RestaurantSummary>();
  for (const entry of trace) {
    if (
      entry.isError ||
      entry.name !== "search_restaurants" ||
      !entry.result ||
      typeof entry.result !== "object"
    ) {
      continue;
    }
    const r = entry.result as { restaurants?: RestaurantSummary[] };
    if (Array.isArray(r.restaurants)) {
      for (const rest of r.restaurants.slice(0, 6)) {
        if (rest?.id && !seen.has(rest.id)) {
          seen.set(rest.id, rest);
        }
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
  if (typeof window !== "undefined") {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    window.dispatchEvent(new Event("twiggy-tts-end"));
  }
}

function playWakeChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 gentle Genie chime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.08, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.17);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // ignore audio chime failures
  }
}

function speakWakeAck(speechLocale: string, voiceReplies: boolean) {
  playWakeChime();
  if (!voiceReplies || typeof window === "undefined" || !("speechSynthesis" in window)) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();
    const ackText =
      speechLocale.startsWith("te")
        ? "చెప్పండి, నేను వింటున్నాను!"
        : speechLocale.startsWith("hi")
          ? "जी हाँ, मैं सुन रही हूँ!"
          : "Yes, I'm listening!";
    const utter = new SpeechSynthesisUtterance(ackText);
    const voices = window.speechSynthesis.getVoices();
    const prefix = speechLocale.split("-")[0].toLowerCase();
    const match =
      voices.find((v) => v.lang.toLowerCase() === speechLocale.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ||
      voices.find((v) => v.lang.toLowerCase() === "en-in");
    if (match) {
      utter.voice = match;
      utter.lang = match.lang;
    } else {
      utter.text = "Yes, I'm listening!";
      utter.lang = "en-IN";
    }
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      window.dispatchEvent(new Event("twiggy-tts-end"));
    };
    const t = window.setTimeout(end, 3000);
    utter.onstart = () => window.dispatchEvent(new Event("twiggy-tts-start"));
    utter.onend = () => {
      window.clearTimeout(t);
      end();
    };
    utter.onerror = () => {
      window.clearTimeout(t);
      end();
    };
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore TTS ack error
  }
}

const WAKE_WORD_REGEX =
  /(?:\b(?:hello|helo|hlo|hey|hi|ok|okay)\s+(?:g[ei]+n+[iey]+|j[ei]+n+[iey]+|z[ei]+n+[iey]+|g[ei]+n+e|jeanie|jenny|gini|jini)\b|హలో\s*జీనీ|హే\s*జీనీ|हेलो\s*जिनी|हेलो\s*जीनी)/i;

export function ChatView({
  messages,
  sending,
  activeToolName,
  preferredLanguage,
  detectedLanguage,
  onChangeLanguage,
  onTranscribeVoice,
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
  detectedLanguage?: string | null;
  onChangeLanguage: (lang: string, speechLocale: string) => void;
  onTranscribeVoice?: (
    audioBase64: string,
    mimeType: string,
    languageHint?: string
  ) => Promise<{ transcript: string; detectedLanguage: string }>;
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
  const [wakeAckBanner, setWakeAckBanner] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [pendingVoiceCmd, setPendingVoiceCmd] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const manualRecRef = useRef<SpeechRecognitionLike | null>(null);
  const manualRecorderRef = useRef<MediaRecorder | null>(null);
  const manualStreamRef = useRef<MediaStream | null>(null);
  const wakeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeSilenceTimerRef = useRef<number | null>(null);
  const wakeCaptureTimeoutRef = useRef<number | null>(null);
  const wakeAckTimerRef = useRef<number | null>(null);
  const ttsSpeakingRef = useRef(false);
  const voiceRepliesRef = useRef(voiceReplies);
  voiceRepliesRef.current = voiceReplies;
  const speechLocaleRef = useRef("en-IN");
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
  speechLocaleRef.current = currentLangMeta.speech;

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

  // Continuous "Hello Genie" wake-word listener when enabled (resets cleanly per command + watchdog recovery)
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
      if (wakeAckTimerRef.current) {
        window.clearTimeout(wakeAckTimerRef.current);
        wakeAckTimerRef.current = null;
      }
      setWakeCapturing(false);
      setWakeAckBanner(false);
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
        'Hands-free "Hello Genie" requires Chrome or Edge Web Speech API (or click the Mic button for any-language recording).'
      );
      setWakeMode(false);
      return;
    }

    setVoiceError(null);
    let cancelled = false;
    let activeCapture = false;
    let lastCommand = "";
    let processedIndex = 0;
    let recRunning = false;
    let lastRestartAt = Date.now();
    let restartTimer: number | null = null;
    let ackedCurrentWake = false;

    const clearTimers = () => {
      if (wakeSilenceTimerRef.current) {
        window.clearTimeout(wakeSilenceTimerRef.current);
        wakeSilenceTimerRef.current = null;
      }
      if (wakeCaptureTimeoutRef.current) {
        window.clearTimeout(wakeCaptureTimeoutRef.current);
        wakeCaptureTimeoutRef.current = null;
      }
      if (wakeAckTimerRef.current) {
        window.clearTimeout(wakeAckTimerRef.current);
        wakeAckTimerRef.current = null;
      }
    };

    const resetCapture = () => {
      clearTimers();
      activeCapture = false;
      ackedCurrentWake = false;
      lastCommand = "";
      setWakeCapturing(false);
      setWakeAckBanner(false);
    };

    const recycleSession = (delayMs = 140) => {
      const curr = wakeRecRef.current;
      wakeRecRef.current = null;
      recRunning = false;
      if (curr) {
        try {
          curr.stop();
        } catch {
          // ignore stop errors
        }
      }
      if (restartTimer) window.clearTimeout(restartTimer);
      restartTimer = window.setTimeout(() => {
        if (!cancelled) startWakeRec();
      }, delayMs);
    };

    const dispatchCapturedCommand = (cmd: string) => {
      const cleaned = cmd.replace(WAKE_WORD_REGEX, "").trim();
      resetCapture();
      if (!cleaned) return;
      cancelSpeechOutput();
      setInput("");
      if (sendingRef.current) {
        setPendingVoiceCmd(cleaned);
      } else {
        void onSendRef.current(cleaned);
      }
      // Recycle SpeechRecognition immediately so buffer & cursor start completely fresh for next "Hello Genie"!
      recycleSession(160);
    };

    const armInactivityTimeout = () => {
      if (wakeCaptureTimeoutRef.current) {
        window.clearTimeout(wakeCaptureTimeoutRef.current);
      }
      wakeCaptureTimeoutRef.current = window.setTimeout(() => {
        if (activeCapture && !lastCommand.trim()) {
          resetCapture();
          recycleSession(120);
        }
      }, 12000);
    };

    const startWakeRec = () => {
      if (cancelled || recRunning) return;
      lastRestartAt = Date.now();
      const rec = new SR() as SpeechRecognitionLike;
      rec.lang = speechLocaleRef.current;
      rec.continuous = true;
      rec.interimResults = true;
      processedIndex = 0;
      let restartDelay = 200;
      recRunning = true;

      rec.onresult = (ev) => {
        lastRestartAt = Date.now();
        let transcript = "";
        for (let i = processedIndex; i < ev.results.length; i++) {
          transcript += " " + (ev.results[i]?.[0]?.transcript ?? "");
        }
        transcript = transcript.trim();
        if (!transcript) return;

        if (!activeCapture) {
          const match = WAKE_WORD_REGEX.exec(transcript);
          if (!match) {
            if (ev.results.length > 0 && ev.results[ev.results.length - 1]?.isFinal) {
              // Advance cursor past stale non-wake noise while keeping tail word in case "Hello"+"Genie" split
              processedIndex = Math.max(0, ev.results.length - 1);
            }
            return;
          }

          cancelSpeechOutput();
          activeCapture = true;
          ackedCurrentWake = false;
          setWakeCapturing(true);
          setWakeAckBanner(false);
          playWakeChime();
          armInactivityTimeout();

          const afterWake = transcript
            .slice(match.index + match[0].length)
            .replace(/^[\s,.:;!?-]+/, "");
          lastCommand = afterWake;
          setInput(afterWake);

          // If user called ONLY "Hello Genie" without immediately stating a command, respond right away after 950ms!
          if (!afterWake.trim()) {
            wakeAckTimerRef.current = window.setTimeout(() => {
              if (activeCapture && !lastCommand.trim() && !ackedCurrentWake) {
                ackedCurrentWake = true;
                setWakeAckBanner(true);
                speakWakeAck(speechLocaleRef.current, voiceRepliesRef.current);
              }
            }, 950);
          }
        } else {
          const allMatches = [
            ...transcript.matchAll(new RegExp(WAKE_WORD_REGEX.source, "gi")),
          ];
          const lastMatch = allMatches[allMatches.length - 1];
          const cmd =
            lastMatch && lastMatch.index !== undefined
              ? transcript
                  .slice(lastMatch.index + lastMatch[0].length)
                  .replace(/^[\s,.:;!?-]+/, "")
              : transcript;
          // Ignore Genie's own short wake confirmation if picked up by mic
          if (!/^(yes i'?m listening|i'?m listening)$/i.test(cmd.trim())) {
            lastCommand = cmd;
            if (cmd.trim() && wakeAckTimerRef.current) {
              window.clearTimeout(wakeAckTimerRef.current);
              wakeAckTimerRef.current = null;
            }
            setInput(cmd);
          }
        }

        if (activeCapture && lastCommand.trim()) {
          if (wakeSilenceTimerRef.current) {
            window.clearTimeout(wakeSilenceTimerRef.current);
          }
          const latestChunk = ev.results[ev.results.length - 1];
          const delay = latestChunk?.isFinal ? 850 : 1400;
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
          recRunning = false;
          setWakeMode(false);
          return;
        }
        if (errCode === "network" || errCode === "aborted" || errCode === "audio-capture") {
          restartDelay = 450;
        }
      };

      rec.onend = () => {
        recRunning = false;
        if (cancelled || wakeRecRef.current !== rec) return;
        if (activeCapture && lastCommand.trim()) {
          dispatchCapturedCommand(lastCommand);
          return;
        }
        if (restartTimer) window.clearTimeout(restartTimer);
        restartTimer = window.setTimeout(() => {
          if (!cancelled) startWakeRec();
        }, restartDelay);
      };

      wakeRecRef.current = rec;
      try {
        rec.start();
      } catch {
        recRunning = false;
        if (restartTimer) window.clearTimeout(restartTimer);
        restartTimer = window.setTimeout(() => {
          if (!cancelled && wakeRecRef.current === rec) {
            wakeRecRef.current = null;
            startWakeRec();
          }
        }, 350);
      }
    };

    startWakeRec();

    // Watchdog keep-alive: if Chrome silently stalls after TTS or idle timeout, revive Hello Genie automatically
    const watchdogInterval = window.setInterval(() => {
      if (cancelled) return;
      if (!recRunning && !restartTimer && Date.now() - lastRestartAt > 1200) {
        wakeRecRef.current = null;
        startWakeRec();
      }
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(watchdogInterval);
      if (restartTimer) window.clearTimeout(restartTimer);
      clearTimers();
      const active = wakeRecRef.current;
      wakeRecRef.current = null;
      recRunning = false;
      try {
        active?.stop();
      } catch {
        // ignore stop errors
      }
      setWakeCapturing(false);
      setWakeAckBanner(false);
    };
  }, [wakeMode, currentLangMeta.speech]);

  const stopManualAudioCapture = () => {
    if (manualRecRef.current) {
      try {
        manualRecRef.current.stop();
      } catch {
        // ignore
      }
      manualRecRef.current = null;
    }
    if (manualRecorderRef.current && manualRecorderRef.current.state !== "inactive") {
      try {
        manualRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (manualStreamRef.current) {
      manualStreamRef.current.getTracks().forEach((t) => t.stop());
      manualStreamRef.current = null;
    }
  };

  const startGeminiAudioMic = async () => {
    if (
      !onTranscribeVoice ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      manualStreamRef.current = stream;
      const mimePrefs = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg",
      ];
      const mimeType =
        mimePrefs.find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      manualRecorderRef.current = recorder;
      const chunks: Blob[] = [];
      setListening(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        const usedMime = recorder.mimeType || mimeType || "audio/webm";
        manualRecorderRef.current = null;
        if (manualStreamRef.current) {
          manualStreamRef.current.getTracks().forEach((t) => t.stop());
          manualStreamRef.current = null;
        }
        setListening(false);
        if (!chunks.length) return;

        const blob = new Blob(chunks, { type: usedMime });
        const b64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const s = String(reader.result || "");
            resolve(s.includes(",") ? s.split(",")[1] : s);
          };
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });

        try {
          setInput("Detecting language & transcribing...");
          const res = await onTranscribeVoice(b64, usedMime, preferredLanguage);
          const cleaned = (res.transcript || "").replace(WAKE_WORD_REGEX, "").trim();
          setInput("");
          if (!cleaned) {
            setVoiceError("Could not detect clear speech. Please try again.");
            return;
          }
          if (sendingRef.current) {
            setPendingVoiceCmd(cleaned);
          } else {
            void onSendRef.current(cleaned);
          }
        } catch (err) {
          setInput("");
          setVoiceError(
            err instanceof Error
              ? err.message
              : "Could not transcribe voice audio."
          );
        }
      };

      recorder.start();
      return true;
    } catch (err) {
      stopManualAudioCapture();
      setListening(false);
      setVoiceError(
        err instanceof Error
          ? `Microphone error: ${err.message}`
          : "Microphone access denied."
      );
      return true;
    }
  };

  const handleVoiceInput = () => {
    cancelSpeechOutput();
    setVoiceError(null);

    if (listening) {
      stopManualAudioCapture();
      setListening(false);
      return;
    }

    if (wakeMode) {
      setWakeMode(false);
    }

    // When Auto (Any Language) is chosen & MediaRecorder + Gemini audio are available, use native multilingual audio recognition!
    if (
      preferredLanguage === "auto" &&
      onTranscribeVoice &&
      typeof MediaRecorder !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia)
    ) {
      void startGeminiAudioMic();
      return;
    }

    const SR =
      (window as unknown as { SpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;
    if (!SR) {
      void startGeminiAudioMic().then((started) => {
        if (!started) {
          setVoiceError(
            "Voice input requires Chrome/Edge Web Speech API or browser microphone access."
          );
        }
      });
      return;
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
        return;
      }
      // Graceful fallback to Gemini Audio recording if browser Speech API fails
      if (!captured.trim() && (ev?.error === "network" || ev?.error === "language-not-supported")) {
        void startGeminiAudioMic();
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
          {preferredLanguage === "auto" && (detectedLanguage || input.trim()) && (
            <span className="text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold shrink-0">
              Lang: {input.trim() ? detectTextLanguageAndLocale(input).language : detectedLanguage}
            </span>
          )}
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
          messages.map((m, idx) => {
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

            const prevUserMsg =
              idx > 0 && messages[idx - 1]?.role === "user"
                ? messages[idx - 1].content
                : "";
            const dishes =
              m.dishes ?? extractDishesFromTrace(m.toolTrace ?? [], prevUserMsg);
            const restaurants = extractRestaurantsFromTrace(
              m.toolTrace ?? [],
              dishes.length > 0
            );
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

                  {restaurants.length > 0 && !m.preview && !order && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {restaurants.map((rest) => (
                        <div
                          key={rest.id}
                          className="rounded-xl border border-orange-100 bg-white p-3 flex items-center justify-between gap-2 shadow-2xs"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate flex items-center gap-1">
                              <Store className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                              <span className="truncate">{rest.name}</span>
                            </p>
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {rest.cuisine}
                            </p>
                            <p className="text-[11px] text-slate-600 flex items-center gap-2 mt-1 flex-wrap">
                              <span className="inline-flex items-center gap-0.5 font-semibold text-amber-600">
                                <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                {rest.rating}
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <MapPin className="w-3 h-3 text-slate-400" />
                                {rest.distance_km} km
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <Clock className="w-3 h-3 text-slate-400" />
                                {rest.eta_minutes}m
                              </span>
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() =>
                              void onSendMessage(`Show menu for ${rest.name}`)
                            }
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-500 hover:text-white text-orange-700 border border-orange-200 text-[11px] font-semibold transition cursor-pointer"
                          >
                            View Menu
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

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
                    ? preferredLanguage === "auto" && onTranscribeVoice
                      ? "Recording in ANY language — click Mic again when finished speaking"
                      : "Mic active — speak your command now (auto-sends when done)"
                    : wakeAckBanner
                      ? 'Yes, I\'m listening! Speak your command now...'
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
