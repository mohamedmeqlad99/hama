// Profiles, avatars, friendships, leaderboards and discovery. Every call runs
// as the signed-in user; visibility and integrity are enforced by the RPCs in
// supabase/migrations/20261201120000_profiles_friends_leaderboards.sql.
import type { SupabaseClient } from "@supabase/supabase-js";
import { avatarObjectPath } from "./avatar-image";

export interface ProfileCard { id: string; username: string; display_name: string | null; avatar_path: string | null; avatar: string | null; level: number;
  title?: string | null; frame?: string | null; effect?: string | null; name_effect?: string | null }
export type Relationship = "self" | "friends" | "outgoing" | "incoming" | "none";
export interface ProfileSettings {
  is_public: boolean; searchable: boolean; leaderboard_visibility: "public" | "friends" | "hidden";
  show_focus_hours: boolean; show_achievements: boolean; show_activity: boolean; show_activity_status: boolean;
}
export interface ProfileStats {
  total_focus_seconds: number; session_count: number; completed_tasks: number; current_streak: number;
  longest_streak: number; week_focus_seconds: number; today_focus_seconds: number;
}
export interface FullProfile extends ProfileCard {
  bio: string; joined_at: string; total_xp: number; relationship: Relationship; private: boolean; friend_count: number;
  world: { stage: number; minutes: number };
  settings?: ProfileSettings; stats?: ProfileStats;
  achievements?: { code: string; unlocked_at: string }[];
  heatmap?: { day: string; seconds: number }[]; timezone?: string;
  online?: boolean | null; focusing?: boolean | null;
  groups?: { id: string; name: string }[];
}
export interface FriendEntry extends ProfileCard { online?: boolean | null; focusing?: boolean | null; since?: string | null }
export interface FriendsOverview {
  friends: FriendEntry[]; incoming: FriendEntry[]; outgoing: FriendEntry[];
  achievements: (ProfileCard & { code: string; unlocked_at: string })[];
}
export type BoardMetric = "focus" | "xp" | "streak";
export type BoardPeriod = "day" | "week" | "month" | "all";
export type BoardScope = "global" | "friends";
export interface BoardRow { rank: number; user_id: string; username: string; display_name: string | null; avatar_path: string | null; avatar: string | null; level: number; score: number; streak: number; is_self: boolean }
export type DiscoverCategory = "focused" | "rising" | "consistent" | "achievers" | "active";
export interface DiscoverRow { user_id: string; username: string; display_name: string | null; avatar_path: string | null; avatar: string | null; level: number; week_focus_seconds: number | null; streak: number | null; achievement_count: number | null }

export const viewerTimezone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

async function rpc<T>(client: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const getProfile = (c: SupabaseClient, username: string) => rpc<FullProfile | null>(c, "get_profile", { p_username: username });
export const getMyProfile = (c: SupabaseClient) => rpc<FullProfile | null>(c, "get_my_profile");
export const sendFriendRequest = (c: SupabaseClient, id: string) => rpc<Relationship>(c, "send_friend_request", { p_target: id });
export const cancelFriendRequest = (c: SupabaseClient, id: string) => rpc<Relationship>(c, "cancel_friend_request", { p_target: id });
export const respondFriendRequest = (c: SupabaseClient, id: string, accept: boolean) => rpc<Relationship>(c, "respond_friend_request", { p_target: id, p_accept: accept });
export const removeFriend = (c: SupabaseClient, id: string) => rpc<Relationship>(c, "remove_friend", { p_target: id });
export const friendsOverview = (c: SupabaseClient) => rpc<FriendsOverview>(c, "friends_overview");
export const incomingRequestCount = (c: SupabaseClient) => rpc<number>(c, "incoming_friend_request_count");
export const touchLastSeen = (c: SupabaseClient) => rpc<void>(c, "touch_last_seen");
export const searchUsers = (c: SupabaseClient, query: string) => rpc<(ProfileCard & { bio: string })[]>(c, "search_profiles", { p_query: query });

export async function leaderboard(c: SupabaseClient, metric: BoardMetric, period: BoardPeriod, scope: BoardScope, limit = 50) {
  const rows = await rpc<BoardRow[]>(c, "leaderboard", { p_metric: metric, p_period: period, p_scope: scope, p_tz: viewerTimezone(), p_limit: limit });
  return (rows || []).map(r => ({ ...r, rank: Number(r.rank), score: Number(r.score) }));
}

export async function discoverUsers(c: SupabaseClient, category: DiscoverCategory) {
  const rows = await rpc<DiscoverRow[]>(c, "discover_users", { p_category: category, p_tz: viewerTimezone() });
  return (rows || []).map(r => ({ ...r, week_focus_seconds: r.week_focus_seconds === null ? null : Number(r.week_focus_seconds) }));
}

/** Keep the stored timezone current so streak days match the user's clock. */
export async function syncTimezone(c: SupabaseClient, userId: string) {
  const tz = viewerTimezone();
  await c.from("user_settings").update({ timezone: tz }).eq("user_id", userId).neq("timezone", tz);
}

export type ProfileEdit = Partial<Pick<FullProfile, "display_name" | "bio">> & Partial<ProfileSettings> & { avatar_path?: string | null };

export async function updateProfile(c: SupabaseClient, userId: string, edit: ProfileEdit) {
  const { error } = await c.from("profiles").update(edit).eq("id", userId);
  if (error) throw error;
}

export function avatarUrl(c: SupabaseClient | null, path: string | null | undefined) {
  if (!c || !path) return null;
  return c.storage.from("avatars").getPublicUrl(path).data.publicUrl;
}

/** Uploads a new avatar, points the profile at it, then removes the old file. */
export async function replaceAvatar(c: SupabaseClient, userId: string, image: Blob, previousPath: string | null) {
  const path = avatarObjectPath(userId, Date.now(), image.type);
  const { error } = await c.storage.from("avatars").upload(path, image, { contentType: image.type || "image/webp", cacheControl: "31536000", upsert: false });
  if (error) throw error;
  try { await updateProfile(c, userId, { avatar_path: path }); }
  catch (e) { await c.storage.from("avatars").remove([path]); throw e; }
  if (previousPath && previousPath !== path) await c.storage.from("avatars").remove([previousPath]).catch(() => undefined);
  return path;
}

export async function removeAvatar(c: SupabaseClient, userId: string, path: string) {
  await updateProfile(c, userId, { avatar_path: null });
  await c.storage.from("avatars").remove([path]).catch(() => undefined);
}
