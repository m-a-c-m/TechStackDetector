export type Lang = "es" | "en";

export function langFrom(value: string | null): Lang {
  return value === "es" ? "es" : "en";
}

const TEXT = {
  rateLimit: ["Demasiadas peticiones. Espera un minuto y vuelve a intentarlo.", "Too many requests. Wait a minute and try again."],
  invalidUrl: ["URL no válida.", "Invalid URL."],
  blocked: ["La dirección apunta a una red privada o interna y está bloqueada.", "The address points to a private or internal network and is blocked."],
  fetchFailed: ["No se pudo conectar con la web.", "Could not connect to the site."],
  readFailed: ["Se interrumpió la descarga de la página.", "The page download was interrupted."],
  timeout: ["La web tardó demasiado en responder.", "The site took too long to respond."],
  notHtml: ["La URL no devuelve HTML.", "URL does not return HTML."],
  internal: ["No se pudo analizar la página. Inténtalo de nuevo.", "The page could not be analyzed. Try again."],
} as const;

export type PageTextKey = keyof typeof TEXT;

const REASONS: Record<string, [string, string]> = {
  "Invalid URL": ["URL no válida.", "Invalid URL."],
  "Only http and https are allowed": ["Solo se permiten URLs http y https.", "Only http and https URLs are allowed."],
  "Blocked private address": ["La dirección apunta a una red privada o interna y está bloqueada.", "The address points to a private or internal network and is blocked."],
  "Blocked host": ["Este host está bloqueado.", "This host is blocked."],
  "Host did not resolve": ["El dominio no resuelve a ninguna dirección.", "The domain does not resolve to any address."],
  "Invalid redirect": ["Redirección no válida: la cabecera Location es incorrecta.", "Invalid redirect: the Location header is malformed."],
  "Too many redirects": ["Demasiadas redirecciones: la cadena no termina.", "Too many redirects: the chain does not end."],
};

export function pageText(key: PageTextKey, lang: Lang): string {
  return TEXT[key][lang === "es" ? 0 : 1];
}

export function reasonText(reason: string, lang: Lang): string {
  const pair = REASONS[reason];
  return pair ? pair[lang === "es" ? 0 : 1] : pageText("fetchFailed", lang);
}

export function isTimeout(err: unknown): boolean {
  if (typeof err !== "object" || err === null || !("name" in err)) return false;
  return err.name === "TimeoutError" || err.name === "AbortError";
}
