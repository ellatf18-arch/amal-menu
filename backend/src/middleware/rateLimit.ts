import { RateLimitError } from "../errors.js";

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(key: string, maxRequests: number, windowSeconds: number, nowMs = Date.now()): void {
    const windowMs = Math.max(1, windowSeconds) * 1000;
    const cutoff = nowMs - windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0] ?? nowMs;
      const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      this.buckets.set(key, timestamps);
      throw new RateLimitError(retryAfter);
    }

    timestamps.push(nowMs);
    this.buckets.set(key, timestamps);
  }
}
