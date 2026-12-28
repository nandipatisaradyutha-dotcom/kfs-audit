/**
 * In-memory sliding-window per-IP rate limiter for API routes.
 */

import type { NextFunction, Request, Response } from "express";

const WINDOW_MS = 60_000;

export interface RateLimiter {
  check: (ip: string, now?: number) => boolean;
  reset: () => void;
  middleware: (req: Request, res: Response, next: NextFunction) => void;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim().length > 0) {
    return forwarded.split(",")[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    const first = forwarded[0];
    if (typeof first === "string" && first.trim().length > 0) {
      return first.split(",")[0].trim();
    }
  }
  return req.socket?.remoteAddress || req.ip || "unknown";
}

export function createRateLimiter(limitPerMinute = 20): RateLimiter {
  const buckets = new Map<string, number[]>();

  function check(ip: string, now = Date.now()): boolean {
    const cutoff = now - WINDOW_MS;
    const existing = buckets.get(ip) ?? [];
    const active = existing.filter((timestamp) => timestamp > cutoff);

    if (active.length >= limitPerMinute) {
      buckets.set(ip, active);
      return false;
    }

    active.push(now);
    buckets.set(ip, active);
    return true;
  }

  function reset(): void {
    buckets.clear();
  }

  function middleware(req: Request, res: Response, next: NextFunction): void {
    const ip = getClientIp(req);
    if (!check(ip)) {
      res.status(429).json({
        error: "rate_limited",
        detail: "Too many requests. Try again in a minute.",
      });
      return;
    }
    next();
  }

  return { check, reset, middleware };
}
