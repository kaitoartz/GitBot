/**
 * Text-only snapshot of a conversation whose OpenCode session was killed by an
 * abort. GitBot cannot reuse an aborted session (OpenCode answers "Aborted
 * Retry"), so the next turn gets a fresh one. Without a snapshot the thread
 * keeps its id but the old messages are orphaned: the chat renders only the new
 * session and the agent starts with no memory of what came before.
 *
 * Tool calls are dropped on purpose. They are noise for a memory handoff and
 * the full transcript can still be read from OpenCode's own storage.
 */

export interface HandoffMessage {
  role: string;
  content?: { type: string; text?: string }[];
}

export function summarizeHandoff(
  history: HandoffMessage[],
  maxMessages = 120,
  maxChars = 60000,
): string {
  const lines: string[] = [];
  for (const msg of history) {
    const text = (msg.content ?? [])
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => (block.text as string).trim())
      .join("\n")
      .trim();
    if (!text) continue;
    lines.push(`${msg.role === "user" ? "Usuario" : "Asistente"}: ${text}`);
  }
  let out = lines.slice(-maxMessages).join("\n\n");
  if (out.length > maxChars) out = out.slice(-maxChars);
  return out;
}
