import { Request, Response, NextFunction } from "express";

type Options = {
  windowMs: number; // kitne time ki window (milliseconds)
  max: number; // us window mein max kitni requests
  message: string;
};

export const rateLimiter = ({ windowMs, max, message }: Options) => {
  const hits = new Map<string, { count: number; resetAt: number }>();

  // purani entries saaf karte rahो taaki memory na bhare
  setInterval(() => {
    const now = Date.now();
    for (const [key, v] of hits) {
      if (v.resetAt <= now) hits.delete(key);
    }
  }, windowMs).unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || "unknown";
    const now = Date.now();
    const entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    entry.count += 1;

    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ message });
    }

    next();
  };
};

// Login: 10 try / 15 minute
export const loginLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many login attempts. Please try again after 15 minutes.",
});

// Register: 10 / ghanta
export const registerLimiter = rateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: "Too many accounts created. Please try again later.",
});

// Forgot/Reset password: 5 / ghanta (email spam rokne ke liye)
export const passwordResetLimiter = rateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: "Too many requests. Please try again after an hour.",
});
