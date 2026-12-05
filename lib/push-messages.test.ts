import { describe, expect, it } from "vitest";
import { reminderMessage, sessionDoneMessage } from "./push-messages";
describe("push messages", () => {
  it("mentions the streak", () => {
    expect(reminderMessage("streak", 5, null, "en").title).toContain("5-day streak");
    expect(reminderMessage("streak", 5, null, "ar").title).toContain("٥");
  });
  it("inactive and start messages open the focus page", () => {
    expect(reminderMessage("inactive", 0, 7, "en").body).toContain("7 days");
    expect(reminderMessage("start", 0, 2, "ar").url).toBe("/focus");
  });
  it("session done includes minutes and the body", () => {
    expect(sessionDoneMessage(25, "Planet", "en").body).toBe("25 minutes of focus · Planet added to your galaxy. Take a short break.");
  });
});
