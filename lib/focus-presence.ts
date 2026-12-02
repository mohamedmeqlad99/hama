// Shared "what is the Focus timer doing" state, so study-group presence follows
// the timer automatically. The app shell publishes it; open rooms subscribe.

export type AutoStatus = "focusing" | "break" | "idle";

let current: AutoStatus = "idle";
let openRoom: string | null = null;
const listeners = new Set<(s: AutoStatus) => void>();

export const getAutoStatus = () => current;
export function setAutoStatus(next: AutoStatus) {
  if (next === current) return;
  current = next;
  listeners.forEach(fn => fn(next));
}
export function subscribeAutoStatus(fn: (s: AutoStatus) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** The room currently open on screen manages its own presence; the shell skips it. */
export const getOpenRoom = () => openRoom;
export const setOpenRoom = (id: string | null) => { openRoom = id; };

/** Timer state → group presence. Paused, idle and finished all mean "not focusing". */
export function autoStatusFor(mode: "focus" | "shortBreak" | "longBreak", status: string): AutoStatus {
  if (status !== "running") return "idle";
  return mode === "focus" ? "focusing" : "break";
}
