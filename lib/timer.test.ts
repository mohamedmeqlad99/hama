import { describe, expect, it } from "vitest";
import { createTimerState, startTimer, pauseTimer, tickTimer, nextMode, needsCompletionRecord, isFreshFocusStart, resetTimer } from "./timer";

const durations = { focus: 25, shortBreak: 5, longBreak: 15 };

describe("Pomodoro timer engine", () => {
  it("starts and timestamps the remaining time", () => {
    const state = startTimer(createTimerState(1500), 1_000);
    expect(state.status).toBe("running");
    expect(state.endsAt).toBe(1_501_000);
  });

  it("pauses from the timestamp instead of the display interval", () => {
    const running = startTimer(createTimerState(1500), 1_000);
    const paused = pauseTimer(running, 6_000);
    expect(paused.status).toBe("paused");
    expect(paused.remaining).toBe(1495);
  });

  it("recovers elapsed time after a background gap", () => {
    const running = startTimer(createTimerState(1500), 1_000);
    const recovered = tickTimer(running, 301_000);
    expect(recovered.remaining).toBe(1200);
  });

  it("completes at zero and switches to a short break", () => {
    const running = startTimer(createTimerState(1500), 1_000);
    const completed = tickTimer(running, 1_501_000);
    expect(completed.status).toBe("completed");
    expect(completed.remaining).toBe(0);
    const next = nextMode(completed, durations);
    expect(next.mode).toBe("shortBreak");
    expect(next.remaining).toBe(300);
  });

  it("starts a long break after every fourth focus session", () => {
    const state = createTimerState(1500);
    state.completedFocusSessions = 3;
    state.mode = "focus";
    state.status = "completed";
    const next = nextMode(state, durations);
    expect(next.mode).toBe("longBreak");
  });
});

describe("focus completion bookkeeping", () => {
  const completed = () => tickTimer(startTimer(createTimerState(60), 0), 60_000);

  it("needs recording exactly once after a focus run completes", () => {
    const done = completed();
    expect(needsCompletionRecord(done)).toBe(true);
    expect(needsCompletionRecord({ ...done, recorded: true })).toBe(false);
  });

  it("survives a reload: a persisted recorded flag stays recorded", () => {
    const persisted = JSON.parse(JSON.stringify({ ...completed(), recorded: true }));
    expect(needsCompletionRecord(tickTimer(persisted, 999_999))).toBe(false);
  });

  it("does not record breaks", () => {
    const brk = nextMode(completed(), durations);
    expect(needsCompletionRecord(tickTimer(startTimer(brk, 0), 10_000_000))).toBe(false);
  });

  it("restarting a completed run is a fresh session that will be recorded again", () => {
    const done = { ...completed(), recorded: true, sessionId: "abc" };
    expect(isFreshFocusStart(done)).toBe(true);
    const again = startTimer(done, 100_000);
    expect(again).toMatchObject({ status: "running", remaining: 60, sessionId: null, recorded: false });
  });

  it("treats resume after pause as the same session, not a fresh start", () => {
    const paused = pauseTimer(startTimer(createTimerState(1500), 0), 10_000);
    expect(isFreshFocusStart(paused)).toBe(false);
    expect(isFreshFocusStart(createTimerState(1500))).toBe(true);
  });

  it("advancing to the next mode clears the server session", () => {
    expect(nextMode({ ...completed(), sessionId: "abc", recorded: true }, durations)).toMatchObject({ sessionId: null, recorded: false });
  });
});

describe("reset", () => {
  it("keeps the current mode and its duration (a reset break stays a break)", () => {
    const brk = startTimer(nextMode(tickTimer(startTimer(createTimerState(1500), 0), 1_500_000), durations), 0);
    const reset = resetTimer(brk, durations);
    expect(reset).toMatchObject({ mode: "shortBreak", status: "idle", remaining: 300, completedFocusSessions: 1, sessionId: null });
    expect(isFreshFocusStart(reset)).toBe(false);
  });
});
