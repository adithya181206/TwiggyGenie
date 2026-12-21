import type { NextFunction, Request, Response } from "express";
import { verifyAuthToken } from "../../domain/auth.js";
import { DomainError } from "../../domain/errors.js";

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    isEval: boolean;
    token: string;
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  const queryToken = req.query.token;
  if (typeof queryToken === "string" && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

export function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  if (!token) {
    next(new DomainError("UNAUTHORIZED", "Missing Bearer token."));
    return;
  }
  try {
    const payload = verifyAuthToken(token);
    req.auth = {
      userId: payload.sub,
      isEval: payload.isEval,
      token,
    };
    next();
  } catch (err) {
    next(err);
  }
}
