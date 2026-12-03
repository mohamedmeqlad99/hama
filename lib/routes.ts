// Client-side routes. Every path renders the same app shell (app/[[...slug]]);
// the shell maps the path to a view so profiles and boards are linkable.

export const VIEWS = ["home", "focus", "world", "tasks", "groups", "friends", "leaderboard", "discover", "achievements", "profile", "settings", "insights", "upgrade", "admin"] as const;
export type View = (typeof VIEWS)[number];
export interface Route { view: View; username?: string }

export function parseRoute(pathname: string): Route {
  const parts = pathname.split("/").filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch { return p; } });
  if (parts[0] === "profile" && parts[1]) return { view: "profile", username: parts[1] };
  if (parts[0] === "profile" || parts[0] === "me") return { view: "profile" };
  if (parts[0] === "galaxy") return { view: "world" };
  if (parts[0] && (VIEWS as readonly string[]).includes(parts[0])) return { view: parts[0] as View };
  return { view: "home" };
}

export function routePath(route: Route) {
  if (route.view === "home") return "/";
  if (route.view === "profile" && route.username) return `/profile/${encodeURIComponent(route.username)}`;
  if (route.view === "world") return "/galaxy";
  return `/${route.view}`;
}

export const sameRoute = (a: Route, b: Route) => a.view === b.view && (a.username || "").toLowerCase() === (b.username || "").toLowerCase();
