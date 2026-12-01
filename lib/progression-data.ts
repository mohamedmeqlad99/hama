// Progression reads/writes. All rewards are computed and granted on the server
// (supabase/migrations/20261202120000_progression_system.sql); the client only
// reads state, equips owned cosmetics and picks its showcase.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Category, Rarity } from "./achievements";
import type { RewardKind, RewardState } from "./rewards";

export type QuestPeriod = "daily" | "weekly";
export interface QuestState {
  code: string; period: QuestPeriod; metric: string; difficulty: "easy" | "medium" | "hard"; name_ar: string; name_en: string;
  progress: number; target: number; xp: number; completed: boolean; completed_at: string | null; expires_at: string;
}
export interface AchievementState {
  code: string; category: Category; rarity: Rarity; xp: number; secret: boolean; threshold: number; metric: string;
  unlocked_at: string | null; value: number | null;
}
export type RewardEventKind = "focus" | "streak" | "task" | "group" | "quest" | "quest_clear" | "achievement" | "level_up" | "unlock";
export interface RewardEvent { id: number; kind: RewardEventKind; key: string; xp: number; data: Record<string, unknown>; created_at: string }
export interface Equipped { title: string | null; frame: string | null; effect: string | null; background: string | null; name_effect: string | null; layout: string | null; showcase: string[] }
export interface Progress {
  level: number; total_xp: number; level_floor: number; level_next: number; streak: number;
  quests: QuestState[]; achievements: AchievementState[]; rewards: RewardState[]; equipped: Equipped; recent: RewardEvent[];
}
export interface ProfileExtras {
  background: string | null; layout: string | null; level_floor: number; level_next: number;
  showcase: { code: string; rarity: Rarity; category: Category; unlocked_at: string }[] | null;
  rare: { code: string; rarity: Rarity; unlocked_at: string }[] | null; achievement_count: number | null;
}

export async function getMyProgress(c: SupabaseClient): Promise<Progress> {
  const { data, error } = await c.rpc("get_my_progress");
  if (error) throw error;
  const p = data as Progress;
  return { ...p, total_xp: Number(p.total_xp), level_floor: Number(p.level_floor), level_next: Number(p.level_next), recent: (p.recent || []).map(e => ({ ...e, id: Number(e.id) })) };
}

export async function rewardEventsAfter(c: SupabaseClient, after: number): Promise<RewardEvent[]> {
  const { data, error } = await c.rpc("my_reward_events", { p_after: after });
  if (error) throw error;
  return ((data || []) as RewardEvent[]).map(e => ({ ...e, id: Number(e.id) })).sort((x, y) => x.id - y.id);
}

export async function getProfileExtras(c: SupabaseClient, username: string): Promise<ProfileExtras | null> {
  const { data, error } = await c.rpc("get_profile_extras", { p_username: username });
  if (error) throw error;
  return data as ProfileExtras | null;
}

const COLUMN: Record<RewardKind, string> = { title: "title_code", frame: "frame_code", effect: "effect_code", background: "background_code", name_effect: "name_effect_code", layout: "layout_code" };

/** Equip (or clear with null) an owned cosmetic. The database rejects locked ones. */
export async function equipReward(c: SupabaseClient, userId: string, kind: RewardKind, code: string | null) {
  const { error } = await c.from("profiles").update({ [COLUMN[kind]]: code }).eq("id", userId);
  if (error) throw error;
}

export async function setShowcase(c: SupabaseClient, userId: string, codes: string[]) {
  const { error } = await c.from("profiles").update({ showcase: codes.slice(0, 3) }).eq("id", userId);
  if (error) throw error;
}

// ---------------------------------------------------------------- OAuth
export type OAuthProvider = "google" | "x";

/** Start sign-in with Google or X. Supabase redirects back to the site origin, where the client picks up the session. */
export async function signInWithProvider(c: SupabaseClient, provider: OAuthProvider) {
  const { error } = await c.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.origin } });
  if (error) throw error;
}

/** Link another provider to the signed-in account (requires "Manual linking" enabled in Supabase Auth). */
export async function linkProvider(c: SupabaseClient, provider: OAuthProvider) {
  const { error } = await c.auth.linkIdentity({ provider, options: { redirectTo: `${window.location.origin}/settings` } });
  if (error) throw error;
}

export async function linkedProviders(c: SupabaseClient): Promise<string[]> {
  const { data, error } = await c.auth.getUserIdentities();
  if (error) throw error;
  return (data?.identities || []).map(i => i.provider);
}
