// Sidebar bot order, user-draggable and localStorage-only: server keeps bots
// sorted by name, the owner's manual arrangement lives per browser.
const KEY = "gitbot-bot-order";

export function loadBotOrder(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

export function saveBotOrder(ids: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Private mode or full quota: the order just doesn't persist.
  }
}
