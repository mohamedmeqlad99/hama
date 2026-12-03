// Admin RPCs (all refuse non-admins on the server) + anonymous visit tracking.
import type { SupabaseClient } from "@supabase/supabase-js";

export interface AccountStatus { admin: boolean; suspended: boolean; reason: string | null; premium?: boolean; premium_until?: string | null }
export interface OverviewTotals {
  users: number; new_today: number; new_7d: number; new_30d: number; dau: number; wau: number; mau: number;
  visitors_today: number; visitors_7d: number; sessions_today: number; sessions_7d: number; focusing_now: number;
  focus_hours_total: number; focus_hours_7d: number; groups: number; secret_groups: number; messages_7d: number;
  friendships: number; tasks_done_7d: number; suspended: number; admins: number;
}
export interface DayPoint { day: string; visitors: number; active_users: number; signups: number; sessions: number; focus_minutes: number }
export interface Overview { totals: OverviewTotals; series: DayPoint[]; top_week: { id: string; username: string | null; display_name: string | null; secs: number }[] }
export interface AdminUser {
  id: string; email: string | null; created_at: string; last_sign_in_at: string | null; username: string | null; display_name: string | null;
  avatar_path: string | null; avatar: string | null; last_seen_at: string | null; leaderboard_visibility: string | null; level: number; total_xp: number;
  sessions: number; focus_seconds: number; is_admin: boolean; suspended: boolean; suspended_reason: string | null; providers: string[] | null; is_premium?: boolean; premium_until?: string | null;
}
export interface AdminGroup { id: string; name: string; is_public: boolean; created_at: string; owner_username: string | null; members: number; messages: number }
export interface AdminMessage { id: string; body: string; created_at: string; group_name: string; group_id: string; username: string | null; display_name: string | null; user_id: string }
export interface AdminAction { id: number; action: string; target: string | null; details: Record<string, unknown>; created_at: string; admin_username: string | null; target_username: string | null }

async function rpc<T>(c: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const accountStatus = (c: SupabaseClient) => rpc<AccountStatus>(c, "my_account_status");
export const adminOverview = (c: SupabaseClient, days = 30) => rpc<Overview>(c, "admin_overview", { p_days: days });
export const adminUsers = (c: SupabaseClient, query: string, limit = 50, offset = 0) => rpc<{ total: number; premium?: number; users: AdminUser[] }>(c, "admin_users", { p_query: query, p_limit: limit, p_offset: offset });
export const adminSetSuspended = (c: SupabaseClient, user: string, suspended: boolean, reason = "") => rpc<void>(c, "admin_set_suspended", { p_user: user, p_suspended: suspended, p_reason: reason });
export const adminSetAdmin = (c: SupabaseClient, user: string, admin: boolean) => rpc<void>(c, "admin_set_admin", { p_user: user, p_admin: admin });
export const adminSetPremium = (c: SupabaseClient, user: string, premium: boolean, days: number | null = null) => rpc<void>(c, "admin_set_premium", { p_user: user, p_premium: premium, p_days: days });
export const adminSetLeaderboardHidden = (c: SupabaseClient, user: string, hidden: boolean) => rpc<void>(c, "admin_set_leaderboard_hidden", { p_user: user, p_hidden: hidden });
export const adminGroups = (c: SupabaseClient, query: string) => rpc<AdminGroup[]>(c, "admin_groups", { p_query: query });
export const adminDeleteGroup = (c: SupabaseClient, id: string) => rpc<void>(c, "admin_delete_group", { p_group: id });
export const adminMessages = (c: SupabaseClient, limit = 100) => rpc<AdminMessage[]>(c, "admin_messages", { p_limit: limit });
export const adminDeleteMessage = (c: SupabaseClient, id: string) => rpc<void>(c, "admin_delete_message", { p_message: id });
export const adminRecentActions = (c: SupabaseClient) => rpc<AdminAction[]>(c, "admin_recent_actions");

/**
 * Counts one visit per browser per UTC day (and links it to the account when
 * signed in). The visitor id is random and stays in this browser only.
 */
export function recordVisit(c: SupabaseClient, userId: string | null) {
  try {
    let visitor = localStorage.getItem("hama.visitor");
    if (!visitor) { visitor = crypto.randomUUID(); localStorage.setItem("hama.visitor", visitor); }
    const key = `hama.visit.${new Date().toISOString().slice(0, 10)}`;
    const who = userId || "anon";
    if (localStorage.getItem(key) === who) return;
    void c.rpc("record_visit", { p_visitor: visitor }).then(({ error }) => { if (!error) localStorage.setItem(key, who); });
  } catch { /* storage unavailable: skip */ }
}
