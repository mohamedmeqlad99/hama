// Username rules (must match profiles_username_format in the migration) and
// the pure routing decision for which top-level screen to render.

export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,24}$/;
export const sanitizeUsername = (input: string) => input.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24);
export const isValidUsername = (input: string) => USERNAME_PATTERN.test(input);

export type Screen = "boot" | "welcome" | "auth" | "recovery" | "onboarding" | "app";

export interface ScreenInput {
  backendConfigured: boolean;
  authReady: boolean;
  signedIn: boolean;
  /** null while the signed-in user's profile is still loading. */
  hasUsername: boolean | null;
  recovering: boolean;
  wantsAuth: boolean;
  localStarted: boolean;
}

export function resolveScreen(s: ScreenInput): Screen {
  if (!s.authReady) return "boot";
  if (s.backendConfigured) {
    if (s.recovering && s.signedIn) return "recovery";
    if (!s.signedIn) return s.wantsAuth ? "auth" : "welcome";
    if (s.hasUsername === null) return "boot";
    return s.hasUsername ? "app" : "onboarding";
  }
  // Local mode (no Supabase configured): the app runs on browser storage only.
  return s.localStarted ? "app" : s.wantsAuth ? "auth" : "welcome";
}

/** Supabase reports failed email links (expired, already used) in the URL hash or query. */
export function readAuthRedirectError(hash: string, search: string) {
  for (const raw of [hash.replace(/^#/, ""), search.replace(/^\?/, "")]) {
    const params = new URLSearchParams(raw);
    const description = params.get("error_description");
    if (params.get("error") || description) return { code: params.get("error_code") || params.get("error") || "", description: description || "" };
  }
  return null;
}
