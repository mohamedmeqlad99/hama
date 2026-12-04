import { describe, expect, it } from "vitest";
import { dueBucket, dueInDays, sortTasks } from "./tasks";
import type { Task } from "./hama-data";

const now = new Date(2026, 11, 4, 15);
const task = (id: string, priority: Task["priority"], dueAt: string | null, createdAt = "2026-12-01"): Task =>
  ({ id, title: id, priority, done: false, completedAt: null, dueAt, createdAt });

describe("tasks", () => {
  it("buckets due dates by local day", () => {
    expect(dueBucket(null, now)).toBe("none");
    expect(dueBucket(new Date(2026, 11, 3, 23).toISOString(), now)).toBe("overdue");
    expect(dueBucket(dueInDays(0, now), now)).toBe("today");
    expect(dueBucket(dueInDays(1, now), now)).toBe("tomorrow");
    expect(dueBucket(dueInDays(4, now), now)).toBe("week");
    expect(dueBucket(dueInDays(20, now), now)).toBe("later");
  });
  it("sorts overdue, then today, then by priority", () => {
    const list = [task("later-high", "high", null), task("today-low", "low", dueInDays(0, now)), task("overdue", "low", dueInDays(-2, now)), task("today-high", "high", dueInDays(0, now))];
    expect(sortTasks(list, now).map(t => t.id)).toEqual(["overdue", "today-high", "today-low", "later-high"]);
  });
});
