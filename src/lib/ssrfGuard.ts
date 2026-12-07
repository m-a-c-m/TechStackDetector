import { lookup } from "dns/promises";
import { isIP } from "net";
import { request as httpRequest, type IncomingMessage } from "http";
import { request as httpsRequest, type RequestOptions as HttpsRequestOptions } from "https";
import { pipeline, Readable } from "stream";
import { createBrotliDecompress, createGunzip, createInflate } from "zlib";

function isBlockedIpv4(ip: string): boolean {
  const [a, b, c] = ip.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

function expandIpv6(ip: string): number[] | null {
  let text = ip.toLowerCase().split("%")[0];
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    if (isIP(tail[1]) !== 4) return null;
    const [a, b, c, d] = tail[1].split(".").map(Number);
    text = text.slice(0, -tail[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const out = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return out.some(Number.isNaN) ? null : out;
}

function embeddedIpv4(hi: number, lo: number): string {
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

// Prefijos que llevan una IPv4 dentro (mapeada, compatible, NAT64, 6to4) se juzgan por esa IPv4.
function isBlockedIpv6(ip: string): boolean {
  const g = expandIpv6(ip);
  if (!g) return true;
  const zeros = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
  if (zeros(0, 8)) return true;
  if (zeros(0, 7) && g[7] === 1) return true;
  if (zeros(0, 5) && g[5] === 0xffff) return isBlockedIpv4(embeddedIpv4(g[6], g[7]));
  if (zeros(0, 6)) return isBlockedIpv4(embeddedIpv4(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && zeros(2, 6)) return isBlockedIpv4(embeddedIpv4(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true;
  if (g[0] === 0x2002) return isBlockedIpv4(embeddedIpv4(g[1], g[2]));
  if (g[0] === 0x2001 && g[1] === 0) return true;
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true;
  if (g[0] === 0x100 && zeros(1, 4)) return true;
  if ((g[0] & 0xfe00) === 0xfc00) return true;
  if (g[0] >= 0xfe80) return true;
  return false;
}

function isPrivateIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isBlockedIpv4(ip);
  if (version === 6) return isBlockedIpv6(ip);
  return true;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[(.*)\]$/, "$1").replace(/\.$/, "");
  if (isIP(host)) return isPrivateIp(host);
  return host === "localhost" || host.endsWith(".localhost");
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

type Pin = { address: string; family: 4 | 6 };
type Transport = (url: string, init: RequestInit, pin: Pin) => Promise<Response>;

export function pinnedLookup(address: string, family: 4 | 6) {
  return (
    _hostname: string,
    options: { all?: boolean },
    callback: (err: null, address: string | { address: string; family: number }[], family?: number) => void
  ) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}

const DEFAULT_REQUEST_HEADERS: Record<string, string> = {
  accept: "*/*",
  "accept-language": "*",
  "sec-fetch-mode": "cors",
  "user-agent": "node",
};

const DECODABLE_CODINGS = new Set(["gzip", "x-gzip", "deflate", "br"]);

function decodeBody(source: Readable, contentEncoding: string | null): Readable {
  const codings = (contentEncoding ?? "")
    .split(",")
    .map((coding) => coding.trim().toLowerCase())
    .filter((coding) => coding !== "" && coding !== "identity")
    .reverse();
  if (!codings.every((coding) => DECODABLE_CODINGS.has(coding))) return source;
  let stream = source;
  for (const coding of codings) {
    const decoder =
      coding === "br" ? createBrotliDecompress() : coding === "deflate" ? createInflate() : createGunzip();
    // El error de descompresión llega al lector por el stream de salida, no al recibir la respuesta.
    pipeline(stream, decoder, () => {});
    stream = decoder;
  }
  return stream;
}

export const nodeTransport: Transport = (url, init, pin) =>
  new Promise<Response>((resolve, reject) => {
    const target = new URL(url);
    const host = target.hostname.replace(/^\[(.*)\]$/, "$1");
    const method = init.method ?? "GET";
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const defaults = {
      ...DEFAULT_REQUEST_HEADERS,
      "accept-encoding": target.protocol === "https:" ? "br, gzip, deflate" : "gzip, deflate",
    };
    for (const [name, value] of Object.entries(defaults)) {
      if (!(name in headers)) headers[name] = value;
    }
    const options: HttpsRequestOptions = {
      method,
      headers,
      lookup: pinnedLookup(pin.address, pin.family),
      servername: isIP(host) ? undefined : host,
      signal: init.signal ?? undefined,
    };
    const onResponse = (res: IncomingMessage) => {
      const status = res.statusCode ?? 0;
      const responseHeaders = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (value !== undefined) responseHeaders.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      if (method === "HEAD" || NULL_BODY_STATUSES.has(status)) {
        res.resume();
        resolve(new Response(null, { status, statusText: res.statusMessage, headers: responseHeaders }));
        return;
      }
      const body = Readable.toWeb(decodeBody(res, responseHeaders.get("content-encoding"))) as ReadableStream;
      resolve(new Response(body, { status, statusText: res.statusMessage, headers: responseHeaders }));
    };
    const req =
      target.protocol === "https:"
        ? httpsRequest(target, options, onResponse)
        : httpRequest(target, options, onResponse);
    req.on("error", reject);
    req.end();
  });

// La conexión se fija a la IP validada: si el nombre se volviera a resolver, un DNS con TTL 0
// podría responder otra dirección entre la validación y el connect (DNS rebinding).
export async function safeFetch(
  url: string,
  init: RequestInit = {},
  maxRedirects = 5,
  transport: Transport = nodeTransport
): Promise<{ ok: true; res: Response; finalUrl: string } | { ok: false; reason: string; unresolved?: true }> {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await resolvePublic(current);
    if (!check.ok) return check;
    const res = await transport(current, { ...init, redirect: "manual" }, { address: check.address, family: check.family });
    const location = res.headers.get("location");
    if (maxRedirects === 0 || !REDIRECT_STATUSES.has(res.status) || !location) {
      return { ok: true, res, finalUrl: current };
    }
    try {
      current = new URL(location, current).href;
    } catch {
      return { ok: false, reason: "Invalid redirect" };
    }
  }
  return { ok: false, reason: "Too many redirects" };
}

export async function resolvePublic(
  url: string
): Promise<{ ok: true; address: string; family: 4 | 6 } | { ok: false; reason: string; unresolved?: true }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "Invalid URL" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: "Only http and https are allowed" };
  }
  const host = parsed.hostname.replace(/^\[(.*)\]$/, "$1");
  const version = isIP(host);
  if (version) {
    return isPrivateIp(host)
      ? { ok: false, reason: "Blocked private address" }
      : { ok: true, address: host, family: version === 6 ? 6 : 4 };
  }
  if (isBlockedHostname(host)) return { ok: false, reason: "Blocked host" };
  try {
    const addresses = await lookup(host, { all: true });
    if (addresses.length === 0) return { ok: false, reason: "Host did not resolve", unresolved: true };
    for (const address of addresses) {
      if (isPrivateIp(address.address)) return { ok: false, reason: "Blocked private address" };
    }
    const first = addresses[0];
    return { ok: true, address: first.address, family: first.family === 6 ? 6 : 4 };
  } catch {
    return { ok: false, reason: "Host did not resolve", unresolved: true };
  }
}

export async function assertPublicUrl(
  url: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const check = await resolvePublic(url);
  return check.ok ? { ok: true } : check;
}
