import { Router } from "express";
import { z } from "zod";
import { runGenieTurn } from "../../agent/genieAgent.js";
import { transcribeAudioWithGemini } from "../../agent/llmAdapter.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";

export const agentRouter = Router();

agentRouter.use(requireAuth);

export const ChatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.slice(0, 2000)),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().transform((s) => s.slice(0, 8000)),
      })
    )
    .default([])
    .transform((arr) => arr.slice(-24)),
  extraApprovalConfirmed: z.boolean().optional(),
  hinglishMode: z.boolean().optional(),
  preferredLanguage: z.string().trim().max(40).optional(),
});

const VoiceTranscribeSchema = z.object({
  audioBase64: z.string().min(16).max(12_000_000),
  mimeType: z.string().max(80).default("audio/webm"),
  languageHint: z.string().max(40).optional(),
});

agentRouter.post("/transcribe", async (req: AuthenticatedRequest, res) => {
  const parsed = VoiceTranscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: parsed.error.issues.map((i) => i.message).join("; "),
      },
    });
    return;
  }
  try {
    const out = await transcribeAudioWithGemini(parsed.data);
    res.json(out);
  } catch (err) {
    res.status(500).json({
      error: {
        code: "TRANSCRIBE_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to transcribe voice audio.",
      },
    });
  }
});

agentRouter.post("/chat", async (req: AuthenticatedRequest, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: parsed.error.issues.map((i) => i.message).join("; "),
      },
    });
    return;
  }

  const wantsStream =
    req.headers.accept?.includes("text/event-stream") ||
    req.query.stream === "true";

  if (!wantsStream) {
    try {
      const result = await runGenieTurn({
        userId: req.auth!.userId,
        userToken: req.auth!.token,
        message: parsed.data.message,
        history: parsed.data.history,
        extraApprovalConfirmed: parsed.data.extraApprovalConfirmed,
        hinglishMode: parsed.data.hinglishMode,
        preferredLanguage: parsed.data.preferredLanguage,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: {
          code: "AGENT_ERROR",
          message:
            err instanceof Error ? err.message : "Failed to run Genie agent.",
        },
      });
    }
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await runGenieTurn({
      userId: req.auth!.userId,
      userToken: req.auth!.token,
      message: parsed.data.message,
      history: parsed.data.history,
      extraApprovalConfirmed: parsed.data.extraApprovalConfirmed,
      hinglishMode: parsed.data.hinglishMode,
      preferredLanguage: parsed.data.preferredLanguage,
      onEvent: (ev) => {
        sendEvent(ev.type, ev);
      },
    });
  } catch (err) {
    sendEvent("error", {
      type: "error",
      message:
        err instanceof Error ? err.message : "Failed to run Genie agent.",
    });
  } finally {
    res.end();
  }
});
