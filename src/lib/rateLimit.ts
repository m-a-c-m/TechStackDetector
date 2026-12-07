const MAX_TRACKED_KEYS = 1000;

export type RateLimiter = ((key: string, now?: number) => boolean) & { size: () => number };

export function clientIp(headers: Headers): string {
  // Vercel sobrescribe las tres para evitar spoofing; la de Vercel gana porque un proxy delante podría reescribir x-forwarded-for.
  const ip =
    headers.get("x-vercel-forwarded-for") ?? headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0];
  return ip?.trim() || "unknown";
}

export function createRateLimiter(max: number, windowMs: number): RateLimiter {
  const hits = new Map<string, number[]>();

  const sweep = (now: number) => {
    for (const [key, stamps] of hits) {
      if (!stamps.some((t) => now - t < windowMs)) hits.delete(key);
    }
  };

  const allow = (key: string, now = Date.now()): boolean => {
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    const allowed = recent.length < max;
    if (allowed) recent.push(now);
    if (recent.length > 0) hits.set(key, recent);
    else hits.delete(key);
    if (hits.size > MAX_TRACKED_KEYS) sweep(now);
    return allowed;
  };

  return Object.assign(allow, { size: () => hits.size });
}
