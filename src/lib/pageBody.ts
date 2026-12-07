export const MAX_HTML_BYTES = 2_000_000;

const SNIFF_BYTES = 4096;
const HEADER_CHARSET = /charset\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i;
const META_CHARSET = /<meta[^>]+charset\s*=\s*["']?\s*([a-zA-Z0-9_\-]+)/i;

export async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = Math.min(value.byteLength, maxBytes - total);
      chunks.push(take === value.byteLength ? value : value.subarray(0, take));
      total += take;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function decodeWith(label: string | undefined, bytes: Uint8Array): string {
  try {
    return new TextDecoder(label ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function sniffMetaCharset(bytes: Uint8Array): string | undefined {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, SNIFF_BYTES));
  return META_CHARSET.exec(head)?.[1];
}

export function decodeHtml(bytes: Uint8Array, contentType?: string): string {
  const declared = HEADER_CHARSET.exec(contentType ?? "")?.[1] ?? sniffMetaCharset(bytes);
  return decodeWith(declared, bytes);
}

export async function readHtml(res: Response): Promise<string> {
  const bytes = await readCapped(res, MAX_HTML_BYTES);
  return decodeHtml(bytes, res.headers.get("content-type") ?? undefined);
}
