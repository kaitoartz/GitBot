// Parser for unified diff text (the shape `GET /diffs` returns) into
// per-file hunks with line numbers, ready to render.

export type DiffLine = {
  kind: "add" | "del" | "ctx";
  text: string;
  /** Line number in the old file; absent on additions. */
  oldNo?: number;
  /** Line number in the new file; absent on deletions. */
  newNo?: number;
};

export type DiffHunk = {
  /** The `@@ -a,b +c,d @@ …` header, rendered as a section separator. */
  header: string;
  lines: DiffLine[];
};

export type FileDiff = {
  /** Path as the diff names it (b-side). */
  file: string;
  added: number;
  removed: number;
  /** True for the synthetic "new file" diffs the backend appends. */
  isNew: boolean;
  hunks: DiffHunk[];
};

export function parseUnifiedDiff(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let current: FileDiff | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;

  for (const raw of text.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      // b-path: text after "b/" in the last pair on the line.
      const b = raw.split(" b/").pop() ?? "";
      current = { file: b, added: 0, removed: 0, isNew: false, hunks: [] };
      files.push(current);
      hunk = null;
      continue;
    }
    if (!current) continue;
    if (raw.startsWith("new file mode")) {
      current.isNew = true;
      continue;
    }
    const hunkMatch = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
    if (hunkMatch) {
      oldNo = Number(hunkMatch[1]);
      newNo = Number(hunkMatch[2]);
      hunk = { header: raw, lines: [] };
      current.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue; // headers (---, +++, index) before the first hunk
    if (raw.startsWith("+")) {
      current.added += 1;
      hunk.lines.push({ kind: "add", text: raw.slice(1), newNo: newNo++ });
    } else if (raw.startsWith("-")) {
      current.removed += 1;
      hunk.lines.push({ kind: "del", text: raw.slice(1), oldNo: oldNo++ });
    } else if (raw.startsWith(" ")) {
      hunk.lines.push({ kind: "ctx", text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ });
    } else if (raw === "\\ No newline at end of file") {
      hunk.lines.push({ kind: "ctx", text: raw, oldNo: undefined, newNo: undefined });
    }
  }
  return files.filter((f) => f.hunks.length > 0);
}

/** Unified path form for comparisons: forward slashes, no leading "./". */
function normalizePath(path: string): string {
  return path
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/{2,}/g, "/");
}

/**
 * Parses only the files whose paths are in `only` (turn-scoped view). Tool
 * inputs may carry absolute paths (OpenCode's filePath) while the diff names
 * repo-relative paths, so a suffix match bridges the two.
 */
export function filterFiles(files: FileDiff[], only: string[]): FileDiff[] {
  const want = only.map(normalizePath).filter(Boolean);
  if (!want.length) return [];
  return files.filter((f) => {
    const file = normalizePath(f.file);
    return want.some((p) => p === file || p.endsWith(`/${file}`));
  });
}
