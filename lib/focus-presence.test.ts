import { describe, expect, it, vi } from "vitest";
import { autoStatusFor, getAutoStatus, setAutoStatus, subscribeAutoStatus } from "./focus-presence";

describe("group presence follows the timer", () => {
  it("maps timer state to presence", () => {
    expect(autoStatusFor("focus", "running")).toBe("focusing");
    expect(autoStatusFor("shortBreak", "running")).toBe("break");
    expect(autoStatusFor("longBreak", "running")).toBe("break");
    for (const s of ["paused", "idle", "completed"]) expect(autoStatusFor("focus", s)).toBe("idle");
  });
  it("notifies subscribers only on change", () => {
    const fn = vi.fn();
    const off = subscribeAutoStatus(fn);
    setAutoStatus("focusing"); setAutoStatus("focusing"); setAutoStatus("idle");
    expect(fn.mock.calls.map(c => c[0])).toEqual(["focusing", "idle"]);
    expect(getAutoStatus()).toBe("idle");
    off();
  });
});
