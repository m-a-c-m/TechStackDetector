export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function stripBetween(html: string, open: string, close: string): string {
  const openRe = new RegExp(escapeRe(open), "gi");
  const closeRe = new RegExp(escapeRe(close), "gi");
  let out = "";
  let i = 0;
  for (;;) {
    openRe.lastIndex = i;
    const start = openRe.exec(html);
    if (!start) break;
    closeRe.lastIndex = start.index + start[0].length;
    const end = closeRe.exec(html);
    if (!end) break;
    out += html.slice(i, start.index);
    i = end.index + end[0].length;
  }
  return out + html.slice(i);
}

export function stripTags(html: string, rep = " "): string {
  let out = "";
  let i = 0;
  let open = html.indexOf("<");
  while (open !== -1) {
    const close = html.indexOf(">", open + 1);
    if (close === -1) break;
    if (close === open + 1) {
      open = html.indexOf("<", open + 1);
      continue;
    }
    out += html.slice(i, open) + rep;
    i = close + 1;
    open = html.indexOf("<", i);
  }
  return out + html.slice(i);
}
