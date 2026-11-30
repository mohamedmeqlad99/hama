import { describe, expect, it } from "vitest";
import { isValidUsername, readAuthRedirectError, resolveScreen, sanitizeUsername, ScreenInput } from "./auth-flow";

const base: ScreenInput = { backendConfigured: true, authReady: true, signedIn: false, hasUsername: null, recovering: false, wantsAuth: false, localStarted: false };

describe("screen routing", () => {
  it("waits for the auth check before showing anything", () => {
    expect(resolveScreen({ ...base, authReady: false, signedIn: true })).toBe("boot");
  });

  it("never shows the app to a signed-out user when a backend is configured (logout)", () => {
    expect(resolveScreen({ ...base, localStarted: true, hasUsername: true })).toBe("welcome");
    expect(resolveScreen({ ...base, wantsAuth: true })).toBe("auth");
  });

  it("waits for the profile, then sends users without a username to onboarding", () => {
    expect(resolveScreen({ ...base, signedIn: true })).toBe("boot");
    expect(resolveScreen({ ...base, signedIn: true, hasUsername: false })).toBe("onboarding");
    expect(resolveScreen({ ...base, signedIn: true, hasUsername: true })).toBe("app");
  });

  it("shows the set-new-password screen after a recovery link", () => {
    expect(resolveScreen({ ...base, signedIn: true, hasUsername: true, recovering: true })).toBe("recovery");
    expect(resolveScreen({ ...base, recovering: true })).toBe("welcome");
  });

  it("allows local mode only without a backend", () => {
    expect(resolveScreen({ ...base, backendConfigured: false, localStarted: true })).toBe("app");
    expect(resolveScreen({ ...base, backendConfigured: false })).toBe("welcome");
  });
});

describe("usernames (match the SQL format check)", () => {
  it("sanitizes and validates", () => {
    expect(sanitizeUsername("hé llo!_world")).toBe("hllo_world");
    expect(sanitizeUsername("a".repeat(40))).toHaveLength(24);
    expect(isValidUsername("ab")).toBe(false);
    expect(isValidUsername("hama_focus1")).toBe(true);
    expect(isValidUsername("a".repeat(25))).toBe(false);
  });
});

describe("auth redirect errors", () => {
  it("reads expired-link errors from the hash or query", () => {
    expect(readAuthRedirectError("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired", ""))
      .toEqual({ code: "otp_expired", description: "Email link is invalid or has expired" });
    expect(readAuthRedirectError("", "?error_description=bad")).toEqual({ code: "", description: "bad" });
    expect(readAuthRedirectError("#access_token=x", "")).toBeNull();
  });
});
