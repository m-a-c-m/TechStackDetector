import { escapeRe, stripTags } from "./stripBetween";

type Spec = { literal: string; pattern: RegExp };
type Hit = { start: number; end: number; groups: string[] };
type Gt = (from: number) => number;
export type Scan = { html: string; gt: Gt; tags: Map<string, number[]>; specs: Map<Spec, Hit[]> };

function makeGt(html: string): Gt {
  const gts: number[] = [];
  for (let i = html.indexOf(">"); i !== -1; i = html.indexOf(">", i + 1)) gts.push(i);
  return (from) => {
    let lo = 0;
    let hi = gts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (gts[mid] < from) lo = mid + 1;
      else hi = mid;
    }
    return lo === gts.length ? html.length : gts[lo];
  };
}

export function scanHtml(html: string): Scan {
  return { html, gt: makeGt(html), tags: new Map(), specs: new Map() };
}

function occurrences(scan: Scan, literal: string): number[] {
  const cached = scan.tags.get(literal);
  if (cached) return cached;
  const re = new RegExp(escapeRe(literal), "gi");
  const out: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(scan.html))) {
    out.push(m.index);
    re.lastIndex = m.index + 1;
  }
  scan.tags.set(literal, out);
  return out;
}

function indexCI(html: string, lit: string, from: number): number {
  const re = new RegExp(escapeRe(lit), "gi");
  re.lastIndex = from;
  const m = re.exec(html);
  return m ? m.index : -1;
}

function lastAtMost<T extends { start: number }>(sorted: T[], limit: number): T | undefined {
  let lo = 0;
  let hi = sorted.length - 1;
  let found: T | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].start <= limit) {
      found = sorted[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

function specHits(scan: Scan, spec: Spec): Hit[] {
  const cached = scan.specs.get(spec);
  if (cached) return cached;
  const re = new RegExp(spec.pattern.source, "iy");
  const hits: Hit[] = [];
  for (const start of occurrences(scan, spec.literal)) {
    re.lastIndex = start;
    const m = re.exec(scan.html);
    if (m) hits.push({ start, end: start + m[0].length, groups: m.slice(1) });
  }
  scan.specs.set(spec, hits);
  return hits;
}

function pairAttrs(scan: Scan, tag: string, first: Spec, second: Spec, trailing = false): Hit[] {
  const { gt } = scan;
  const ys = specHits(scan, second);
  const good: { start: number; x: Hit; y: Hit }[] = [];
  for (const x of specHits(scan, first)) {
    const y = lastAtMost(ys, gt(x.end) - 1);
    if (y && y.start > x.end) good.push({ start: x.start, x, y });
  }
  const hits: Hit[] = [];
  let lastEnd = 0;
  for (const p of occurrences(scan, tag)) {
    if (p < lastEnd) continue;
    const g = lastAtMost(good, gt(p + tag.length));
    if (!g || g.start <= p + tag.length) continue;
    const end = trailing ? gt(g.y.end) : g.y.end;
    hits.push({ start: p, end, groups: [...g.x.groups, ...g.y.groups] });
    lastEnd = end;
  }
  return hits;
}

function singleAttr(scan: Scan, tag: string, spec: Spec): Hit[] {
  const { gt } = scan;
  const xs = specHits(scan, spec);
  const hits: Hit[] = [];
  let lastEnd = 0;
  for (const p of occurrences(scan, tag)) {
    if (p < lastEnd) continue;
    const x = lastAtMost(xs, gt(p + tag.length));
    if (!x || x.start <= p + tag.length) continue;
    hits.push({ start: p, end: x.end, groups: x.groups });
    lastEnd = x.end;
  }
  return hits;
}

function attrBlocks(scan: Scan, tag: string, spec: Spec, close: string): string[] {
  const { gt, html } = scan;
  const xs = specHits(scan, spec);
  const out: string[] = [];
  let lastEnd = 0;
  for (const p of occurrences(scan, tag)) {
    if (p < lastEnd) continue;
    const q = gt(p + tag.length);
    if (q === html.length) break;
    const x = lastAtMost(xs, q);
    if (!x || x.start <= p + tag.length) continue;
    const c = indexCI(html, close, q + 1);
    if (c === -1) break;
    out.push(html.slice(q + 1, c));
    lastEnd = c + close.length;
  }
  return out;
}

function contentsBetween(scan: Scan, tag: string, close: string): string[] {
  const { gt, html } = scan;
  const out: string[] = [];
  let lastEnd = 0;
  for (const p of occurrences(scan, tag)) {
    if (p < lastEnd) continue;
    const q = gt(p + tag.length);
    if (q === html.length) break;
    const c = indexCI(html, close, q + 1);
    if (c === -1) break;
    out.push(html.slice(q + 1, c));
    lastEnd = c + close.length;
  }
  return out;
}

export function tagsOf(scan: Scan, tag: string): string[] {
  const { gt, html } = scan;
  const out: string[] = [];
  let lastEnd = 0;
  for (const p of occurrences(scan, tag)) {
    if (p < lastEnd) continue;
    const q = gt(p + tag.length);
    if (q === html.length) break;
    out.push(html.slice(p, q + 1));
    lastEnd = q + 1;
  }
  return out;
}

const CONTENT: Spec = { literal: "content=", pattern: /content=(?:"([^"]*)"|'([^']*)')/ };
const CANONICAL_REL: Spec = { literal: "rel=", pattern: /rel=["']canonical["']/ };
const HREF: Spec = { literal: "href=", pattern: /href=["']([^"']+)["']/ };
const LD_JSON: Spec = { literal: "type=", pattern: /type=["']application\/ld\+json["']/ };
const ALTERNATE_REL: Spec = { literal: "rel=", pattern: /rel=["']alternate["']/ };
const HREFLANG: Spec = { literal: "hreflang=", pattern: /hreflang=["']([^"']+)["']/ };

export function rawMetaContent(scan: Scan, attr: string, val: string): string | undefined {
  const attrSpec: Spec = { literal: `${attr}=`, pattern: new RegExp(`${attr}=["']${escapeRe(val)}["']`) };
  const hit = pairAttrs(scan, "<meta", attrSpec, CONTENT)[0] ?? pairAttrs(scan, "<meta", CONTENT, attrSpec)[0];
  return hit?.groups.find((g) => g !== undefined);
}

export function charsetOf(scan: Scan): string | undefined {
  return (
    singleAttr(scan, "<meta", { literal: "charset=", pattern: /charset=["']?([a-zA-Z0-9\-]+)["']?/ })[0]?.groups[0] ??
    /charset=([a-zA-Z0-9\-]+)/i.exec(scan.html)?.[1]
  );
}

export function langOf(scan: Scan): string | undefined {
  return singleAttr(scan, "<html", { literal: "lang=", pattern: /lang=["']?([a-zA-Z\-]+)["']?/ })[0]?.groups[0];
}

export function canonicalOf(scan: Scan): string | undefined {
  return (
    pairAttrs(scan, "<link", CANONICAL_REL, HREF)[0]?.groups[0] ??
    pairAttrs(scan, "<link", HREF, CANONICAL_REL)[0]?.groups[0]
  );
}

export function hasFaviconLink(scan: Scan): boolean {
  return (
    pairAttrs(
      scan,
      "<link",
      { literal: "rel=", pattern: /rel=["'][^"']*icon[^"']*["']/ },
      { literal: "href=", pattern: /href=["'][^"']+["']/ },
    ).length > 0
  );
}

export function hasJsonLdScript(scan: Scan): boolean {
  return singleAttr(scan, "<script", LD_JSON).length > 0;
}

export function titleOf(scan: Scan): string | undefined {
  return contentsBetween(scan, "<title", "</title>")[0];
}

export function h1Texts(scan: Scan): string[] {
  return contentsBetween(scan, "<h1", "</h1>").map((c) => stripTags(c, "").trim());
}

export function hreflangsOf(scan: Scan): string[] {
  return pairAttrs(scan, "<link", ALTERNATE_REL, HREFLANG, true)
    .map((h) => h.groups[0])
    .filter(Boolean);
}

export function jsonLdBlocksOf(scan: Scan): string[] {
  return attrBlocks(scan, "<script", LD_JSON, "</script>");
}
