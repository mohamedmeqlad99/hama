import { describe, expect, it } from "vitest";
import { createTimerState, startTimer, pauseTimer, tickTimer, nextMode } from "./timer";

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
