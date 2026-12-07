"use client";

import { useState, type FormEvent } from "react";
import type { TechResult } from "@/app/api/tech-stack/route";

const CATEGORY_LABELS: Record<string, string> = {
  server: "Server",
  cdn: "CDN / WAF",
  hosting: "Hosting",
  framework: "Framework",
  cms: "CMS / Platform",
  library: "Libraries",
  analytics: "Analytics",
  payment: "Payment",
  security: "Security",
  language: "Language",
};

export default function TechStackDetector() {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TechResult | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const url = input.trim();
    if (!url) return;

    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(`/api/tech-stack?url=${encodeURIComponent(url)}&lang=en`);
      const body = (await res.json()) as TechResult & { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Detection failed. Try again.");
        return;
      }
      setResult(body);
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  const groups = new Map<string, TechResult["tech"]>();
  for (const item of result?.tech ?? []) {
    const list = groups.get(item.category) ?? [];
    list.push(item);
    groups.set(item.category, list);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="site-url" className="sr-only">Website address</label>
        <input
          id="site-url"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="https://example.com"
          autoComplete="off"
          spellCheck={false}
          className="flex-1 rounded-lg border border-border bg-background px-4 py-3 text-white placeholder:text-text-muted/50 focus:border-primary focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="rounded-lg bg-primary px-6 py-3 font-semibold text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? "Detecting…" : "Detect"}
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {result && (
        <section aria-label="Detected technologies" className="space-y-4">
          <p className="text-sm text-text-muted">
            Final address: <span className="break-all font-mono text-white">{result.finalUrl}</span> · HTTP {result.status}
          </p>

          {result.tech.length === 0 ? (
            <p className="rounded-lg border border-border/40 bg-white/5 px-4 py-3 text-sm text-text-muted">
              No known technologies were detected on this page.
            </p>
          ) : (
            <dl className="divide-y divide-border/30">
              {[...groups.entries()].map(([category, items]) => (
                <div key={category} className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-3 sm:gap-4">
                  <dt className="text-sm text-text-muted">{CATEGORY_LABELS[category] ?? category}</dt>
                  <dd className="sm:col-span-2">
                    <ul className="flex flex-wrap gap-2">
                      {items.map((item) => (
                        <li
                          key={`${category}-${item.name}`}
                          className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs text-primary"
                          title={`Confidence: ${item.confidence}`}
                        >
                          {item.name}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              ))}
            </dl>
          )}

          <p className="text-xs text-text-muted/60">
            Detection is based on response headers and the page markup. Sites can hide or change these signals, so treat the list as a best estimate.
          </p>
        </section>
      )}
    </div>
  );
}
