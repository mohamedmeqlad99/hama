export type TimerStatus = "idle" | "running" | "paused" | "completed";
export type TimerMode = "focus" | "shortBreak" | "longBreak";
export interface TimerState {
  mode: TimerMode;
  status: TimerStatus;
  duration: number;
  remaining: number;
  endsAt: number | null;
  completedFocusSessions: number;
}

export const STORAGE_KEY = "hama.timer.v1";
export const durationFor = (mode: TimerMode, durations: Record<TimerMode, number>) => durations[mode] * 60;

export function createTimerState(durationSeconds: number): TimerState {
  return { mode: "focus", status: "idle", duration: durationSeconds, remaining: durationSeconds, endsAt: null, completedFocusSessions: 0 };
}

export function tickTimer(state: TimerState, now = Date.now()): TimerState {
  if (state.status !== "running" || !state.endsAt) return state;
  const remaining = Math.max(0, Math.ceil((state.endsAt - now) / 1000));
  return remaining === 0 ? { ...state, remaining: 0, status: "completed", endsAt: null } : { ...state, remaining };
}

export function startTimer(state: TimerState, now = Date.now()): TimerState {
  if (state.status === "running") return state;
  const remaining = state.remaining > 0 ? state.remaining : state.duration;
  return { ...state, status: "running", remaining, endsAt: now + remaining * 1000 };
}

export function pauseTimer(state: TimerState, now = Date.now()): TimerState {
  const updated = tickTimer(state, now);
  return updated.status === "running" ? { ...updated, status: "paused", endsAt: null } : updated;
}

export function nextMode(state: TimerState, durations: Record<TimerMode, number>): TimerState {
  const focusCompleted = state.completedFocusSessions + (state.mode === "focus" ? 1 : 0);
  const mode: TimerMode = state.mode === "focus"
    ? (focusCompleted > 0 && focusCompleted % 4 === 0 ? "longBreak" : "shortBreak")
    : "focus";
  const duration = durationFor(mode, durations);
  return { ...state, mode, status: "idle", duration, remaining: duration, endsAt: null, completedFocusSessions: focusCompleted };
}
