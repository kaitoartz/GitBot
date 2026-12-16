export type JsonTokenKind = "key" | "string" | "number" | "boolean" | "null";
export type JsonToken = { kind: JsonTokenKind; value: string };

export function getCodeLanguage(child: unknown): string | null {
  if (!child || typeof child !== "object" || !("props" in child)) return null;
  const props = (child as { props?: { className?: string } }).props;
  const m = props?.className?.match(/language-([\w+#.-]+)/);
  return m ? m[1] : null;
}

export function tokenizeJson(text: string): JsonToken[] {
  const out: JsonToken[] = [];
  const re = /("(?:\\.|[^"\\])*"\s*:)|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false)|null/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ kind: "string", value: text.slice(last, m.index) });
    if (m[1]) out.push({ kind: "key", value: m[1] });
    else if (m[2]) out.push({ kind: "string", value: m[2] });
    else if (m[3]) out.push({ kind: "number", value: m[3] });
    else if (m[4]) out.push({ kind: "boolean", value: m[4] });
    else out.push({ kind: "null", value: m[0] });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ kind: "string", value: text.slice(last) });
  return out;
}

export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    void 0;
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}