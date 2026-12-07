import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { safeFetch } from "@/lib/ssrfGuard";
import { stripBetween } from "@/lib/stripBetween";
import { rawMetaContent, scanHtml, type Scan } from "@/lib/htmlScan";
import { readHtml } from "@/lib/pageBody";
import { isTimeout, langFrom, pageText, reasonText, type Lang } from "@/lib/pageMessages";
import { clientIp, createRateLimiter } from "@/lib/rateLimit";

const MAX_REQUESTS = 5;
const WINDOW_MS = 60_000;
const BLOCKED = /^https?:\/\/(localhost(?=$|[.:/])|(?:127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0)(?=[\d.]*(?:$|[:/])))/i;

const checkRateLimit = createRateLimiter(MAX_REQUESTS, WINDOW_MS);

const schema = z.object({
  url: z
    .string()
    .url()
    .max(2000)
    .refine((v) => !BLOCKED.test(v), "Blocked"),
});

export interface TechItem {
  category: string;
  name: string;
  confidence: "high" | "medium" | "low";
}

export interface TechResult {
  url: string;
  finalUrl: string;
  status: number;
  tech: TechItem[];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "â€“", mdash: "â€”", hellip: "â€¦",
  laquo: "Â«", raquo: "Â»", copy: "Â©", reg: "Â®", iexcl: "Â¡", iquest: "Â¿",
  aacute: "Ã¡", eacute: "Ã©", iacute: "Ã­", oacute: "Ã³", uacute: "Ãº", ntilde: "Ã±", uuml: "Ã¼",
  Aacute: "Ã", Eacute: "Ã‰", Iacute: "Ã", Oacute: "Ã“", Uacute: "Ãš", Ntilde: "Ã‘", Uuml: "Ãœ",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== "#") return NAMED_ENTITIES[e] ?? NAMED_ENTITIES[e.toLowerCase()] ?? m;
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

function metaContent(scan: Scan, attr: string, val: string): string | undefined {
  const raw = rawMetaContent(scan, attr, val);
  return raw === undefined ? undefined : decodeEntities(raw);
}

// Only tags and inline scripts: a page whose text merely mentions "jquery" or "wp-content/" does not use them.
// A manual scan instead of a lazy regex, which goes quadratic on many unclosed <script> tags.
function markupOnly(page: string): string {
  // ASCII-only folding keeps the indexes of page valid: toLowerCase changes the length of "Ä°" and shifts them.
  const lower = page.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const parts: string[] = [];
  let scriptsClose = true;
  for (let i = page.indexOf("<"); i !== -1; ) {
    const end = page.indexOf(">", i);
    if (end === -1) break;
    parts.push(page.slice(i, end + 1));
    let next = end + 1;
    if (scriptsClose && lower.startsWith("<script", i)) {
      const close = lower.indexOf("</script>", next);
      if (close === -1) scriptsClose = false;
      else {
        parts.push(page.slice(next, close));
        next = close;
      }
    }
    i = page.indexOf("<", next);
  }
  return parts.join("\n");
}

function detectTech(page: string, headers: Record<string, string>, scan: Scan): TechItem[] {
  const items: TechItem[] = [];
  const h = (k: string): string => headers[k.toLowerCase()] ?? "";
  const powered = h("x-powered-by").toLowerCase();
  const serverRaw = h("server").trim();
  const server = serverRaw.toLowerCase();
  const html = markupOnly(page);

  // Server
  if (server.includes("nginx")) items.push({ category: "server", name: "Nginx", confidence: "high" });
  else if (server.includes("apache")) items.push({ category: "server", name: "Apache", confidence: "high" });
  else if (server.includes("openresty")) items.push({ category: "server", name: "OpenResty", confidence: "high" });
  else if (server.includes("litespeed")) items.push({ category: "server", name: "LiteSpeed", confidence: "high" });
  else if (server && !server.includes("cloudflare")) items.push({ category: "server", name: serverRaw.split("/")[0], confidence: "medium" });

  // CDN / Hosting
  if (h("cf-ray") || server.includes("cloudflare")) items.push({ category: "cdn", name: "Cloudflare", confidence: "high" });
  if (h("x-varnish") || /varnish/i.test(h("via"))) items.push({ category: "cdn", name: "Varnish", confidence: "high" });
  if (h("x-vercel-id") || h("x-vercel-cache")) items.push({ category: "hosting", name: "Vercel", confidence: "high" });
  if (h("x-netlify-cache-control") || h("x-nf-request-id")) items.push({ category: "hosting", name: "Netlify", confidence: "high" });
  if (h("x-amz-cf-id") || h("x-amz-cf-pop")) items.push({ category: "cdn", name: "AWS CloudFront", confidence: "high" });
  if (h("x-fastly-request-id")) items.push({ category: "cdn", name: "Fastly", confidence: "high" });
  if (h("x-github-request-id")) items.push({ category: "hosting", name: "GitHub Pages", confidence: "high" });
  if (h("x-wpe-request-id")) items.push({ category: "hosting", name: "WP Engine", confidence: "high" });
  if (h("x-kinsta-cache")) items.push({ category: "hosting", name: "Kinsta", confidence: "high" });
  if (h("x-sucuri-id") || h("x-sucuri-cache")) items.push({ category: "cdn", name: "Sucuri WAF", confidence: "high" });

  // Frameworks (SSR/SPA) â€” use else-if so only the most specific match wins
  if (powered.includes("next.js") || html.includes("__NEXT_DATA__") || html.includes("self.__next_f") || html.includes("/_next/static/")) {
    items.push({ category: "framework", name: "Next.js", confidence: "high" });
  } else if (powered.includes("nuxt") || html.includes("__NUXT__") || html.includes("/_nuxt/")) {
    items.push({ category: "framework", name: "Nuxt.js", confidence: "high" });
  } else if (html.includes("___gatsby") || html.includes("gatsby-build-")) {
    items.push({ category: "framework", name: "Gatsby", confidence: "high" });
  } else if (html.includes("__REMIX_MANIFEST") || html.includes('"__remix"')) {
    items.push({ category: "framework", name: "Remix", confidence: "high" });
  } else if (html.includes("__vue_app__") || html.includes("data-v-app")) {
    items.push({ category: "framework", name: "Vue.js", confidence: "high" });
  } else if (html.includes("_nghost-") || html.includes('ng-version="')) {
    items.push({ category: "framework", name: "Angular", confidence: "high" });
  }
  if (/\blaravel_session=/i.test(h("set-cookie"))) items.push({ category: "framework", name: "Laravel", confidence: "high" });

  // CMS â€” independent checks (a site can have WordPress + WooCommerce)
  const isWP = html.includes("wp-content/") || html.includes("wp-json/") || html.includes("wp-includes/");
  if (isWP) {
    items.push({ category: "cms", name: "WordPress", confidence: "high" });
    if (html.includes("woocommerce") || html.includes("/wc-api/")) {
      items.push({ category: "cms", name: "WooCommerce", confidence: "high" });
    }
    if (html.includes("data-elementor-type") || html.includes("elementor-kit-")) {
      items.push({ category: "library", name: "Elementor", confidence: "high" });
    }
  } else if (html.includes("cdn.shopify.com") || html.includes("myshopify.com")) {
    items.push({ category: "cms", name: "Shopify", confidence: "high" });
  } else if (html.includes("webflow.io") || html.includes("data-wf-")) {
    items.push({ category: "cms", name: "Webflow", confidence: "high" });
  } else if (html.includes("static.wixstatic.com")) {
    items.push({ category: "cms", name: "Wix", confidence: "high" });
  } else if (html.includes("assets.squarespace.com")) {
    items.push({ category: "cms", name: "Squarespace", confidence: "high" });
  } else if (html.includes("/ghost/api/") || html.includes("ghost.io")) {
    items.push({ category: "cms", name: "Ghost", confidence: "high" });
  } else if (html.includes("/sites/default/files/") || html.includes("Drupal.settings")) {
    items.push({ category: "cms", name: "Drupal", confidence: "medium" });
  } else if (html.includes("/components/com_") || html.includes("/modules/mod_content")) {
    items.push({ category: "cms", name: "Joomla", confidence: "medium" });
  } else if (html.includes("prestashop") || html.includes("/modules/ps_")) {
    items.push({ category: "cms", name: "PrestaShop", confidence: "high" });
  } else if (html.includes("Mage.Cookies") || html.includes("Magento_")) {
    items.push({ category: "cms", name: "Magento", confidence: "high" });
  }
  const generator = metaContent(scan, "name", "generator")?.trim().replace(/\s+v?\d[\w.-]*$/i, "").slice(0, 40);
  if (generator && !items.some((i) => generator.toLowerCase().startsWith(i.name.toLowerCase()))) {
    items.push({ category: "cms", name: generator, confidence: "high" });
  }

  // Analytics
  if (html.includes("googletagmanager.com/gtm.js") || html.includes("'GTM-")) {
    items.push({ category: "analytics", name: "Google Tag Manager", confidence: "high" });
  }
  if (
    html.includes("googletagmanager.com/gtag/js") ||
    html.includes("google-analytics.com/analytics.js") ||
    html.includes("gtag('config'")
  ) {
    items.push({ category: "analytics", name: "Google Analytics", confidence: "high" });
  }
  if (html.includes("hotjar.com")) items.push({ category: "analytics", name: "Hotjar", confidence: "high" });
  if (html.includes("cdn.amplitude.com")) items.push({ category: "analytics", name: "Amplitude", confidence: "high" });
  if (html.includes("js.intercomcdn.com")) items.push({ category: "analytics", name: "Intercom", confidence: "high" });
  if (html.includes("cdn.segment.com") || html.includes("segment.io/analytics")) {
    items.push({ category: "analytics", name: "Segment", confidence: "high" });
  }
  if (html.includes("static.clarity.ms")) items.push({ category: "analytics", name: "Microsoft Clarity", confidence: "high" });
  if (html.includes("crisp.chat/js/")) items.push({ category: "analytics", name: "Crisp", confidence: "high" });
  if (html.includes("cdn.lr-ingest.io") || html.includes("logrocket.com")) {
    items.push({ category: "analytics", name: "LogRocket", confidence: "high" });
  }

  // Libraries
  if (/jquery[\w.-]*\.js/i.test(html)) {
    items.push({ category: "library", name: "jQuery", confidence: "high" });
  }
  if (html.includes("bootstrap.min.css") || html.includes("bootstrap.bundle.min.js") || html.includes("bootstrap.css")) {
    items.push({ category: "library", name: "Bootstrap", confidence: "high" });
  }
  if (html.includes("font-awesome") || html.includes("fontawesome")) {
    items.push({ category: "library", name: "Font Awesome", confidence: "high" });
  }
  if (html.includes("cdn.tailwindcss.com")) {
    items.push({ category: "library", name: "Tailwind CSS", confidence: "high" });
  }
  if (html.includes("swiperjs.com") || html.includes("swiper.min.js") || html.includes("swiper-bundle")) {
    items.push({ category: "library", name: "Swiper", confidence: "high" });
  }
  if (html.includes("gsap.min.js") || html.includes("gsap.com") || html.includes("TweenMax")) {
    items.push({ category: "library", name: "GSAP", confidence: "high" });
  }

  // Payment
  if (html.includes("js.stripe.com")) {
    items.push({ category: "payment", name: "Stripe", confidence: "high" });
  }
  if (html.includes("paypal.com/sdk/js") || html.includes("paypalobjects.com")) {
    items.push({ category: "payment", name: "PayPal", confidence: "high" });
  }

  // Security / captcha
  if (html.includes("google.com/recaptcha") || html.includes("recaptcha/api.js")) {
    items.push({ category: "security", name: "Google reCAPTCHA", confidence: "high" });
  }
  if (html.includes("hcaptcha.com/1/api.js")) {
    items.push({ category: "security", name: "hCaptcha", confidence: "high" });
  }
  if (html.includes("challenges.cloudflare.com/turnstile")) {
    items.push({ category: "security", name: "CF Turnstile", confidence: "high" });
  }

  // Language
  if (powered.includes("php")) items.push({ category: "language", name: "PHP", confidence: "high" });

  return items;
}

export async function GET(req: NextRequest) {
  const lang = langFrom(req.nextUrl.searchParams.get("lang"));
  try {
    return await analyze(req, lang);
  } catch (err) {
    if (isTimeout(err)) return NextResponse.json({ error: pageText("timeout", lang) }, { status: 504 });
    return NextResponse.json({ error: pageText("internal", lang) }, { status: 500 });
  }
}

async function analyze(req: NextRequest, lang: Lang) {
  if (!checkRateLimit(clientIp(req.headers))) {
    return NextResponse.json({ error: pageText("rateLimit", lang) }, { status: 429 });
  }

  const raw = req.nextUrl.searchParams.get("url") ?? "";
  const parsed = schema.safeParse({ url: raw });
  if (!parsed.success) {
    const blocked = parsed.error.issues.some((i) => i.message === "Blocked");
    return NextResponse.json({ error: pageText(blocked ? "blocked" : "invalidUrl", lang) }, { status: 400 });
  }

  const { url } = parsed.data;

  let res: Response;
  let finalUrl: string;
  try {
    // safeFetch refuses private and reserved addresses, pins the connection to the validated IP
    // and checks every redirect hop.
    const safe = await safeFetch(url, {
      headers: { "User-Agent": "tech-stack-detector/1.0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!safe.ok) return NextResponse.json({ error: reasonText(safe.reason, lang) }, { status: 400 });
    res = safe.res;
    finalUrl = safe.finalUrl;
  } catch (err) {
    if (isTimeout(err)) return NextResponse.json({ error: pageText("timeout", lang) }, { status: 504 });
    return NextResponse.json({ error: pageText("fetchFailed", lang) }, { status: 502 });
  }

  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  headers["set-cookie"] = res.headers.getSetCookie().join("\n");

  const contentType = headers["content-type"] ?? "";
  if (!contentType.includes("text/html")) {
    return NextResponse.json({ error: pageText("notHtml", lang) }, { status: 422 });
  }

  let rawText: string;
  try {
    rawText = await readHtml(res);
  } catch (err) {
    if (isTimeout(err)) return NextResponse.json({ error: pageText("timeout", lang) }, { status: 504 });
    return NextResponse.json({ error: pageText("readFailed", lang) }, { status: 502 });
  }
  const html = stripBetween(rawText.slice(0, 500_000), "<!--", "-->");
  const scan = scanHtml(html);

  return NextResponse.json({
    url,
    finalUrl,
    status: res.status,
    tech: detectTech(html, headers, scan),
  } satisfies TechResult);
}
