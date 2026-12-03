// Supabase reads/writes used by the app. Everything here runs as the signed-in
// user with the publishable key; RLS and the RPCs in supabase/migrations are
// what actually enforce access.
import type { SupabaseClient } from "@supabase/supabase-js";
import { levelForXp, SessionRecord, stageForMinutes, Stats } from "./progress";

export interface Task { id: string; title: string; priority: "low" | "medium" | "high"; done: boolean; completedAt: string | null }
export interface GroupSummary { id: string; name: string; description: string; category: string; is_public: boolean; member_count: number; focusing_count: number; is_member: boolean; is_owner: boolean; invite_code: string | null }
export type RoomStatus = "idle" | "focusing" | "break" | "offline";
export interface RoomMember { user_id: string; username: string | null; display_name: string | null; avatar: string | null; avatar_path: string | null; role: string; status: RoomStatus; today_seconds: number | null; frame: string | null; effect: string | null }
export interface RoomMessage { id: string; user_id: string; body: string; created_at: string }

const HISTORY_LIMIT = 500;

export async function fetchStats(client: SupabaseClient, userId: string): Promise<Stats> {
  const [progress, world, history, count] = await Promise.all([
    client.from("user_progress").select("total_xp,level").eq("user_id", userId).maybeSingle(),
    client.from("world_progress").select("focus_minutes,stage").eq("user_id", userId).maybeSingle(),
    client.from("focus_sessions").select("started_at,duration_seconds").eq("user_id", userId).eq("status", "completed")
      .order("started_at", { ascending: false }).limit(HISTORY_LIMIT),
    client.from("focus_sessions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "completed"),
  ]);
  const error = progress.error || world.error || history.error || count.error;
  if (error) throw error;
  const sessions: SessionRecord[] = (history.data || []).map(row => ({ startedAt: row.started_at, seconds: row.duration_seconds }));
  const totalXp = Number(progress.data?.total_xp || 0);
  const journeyMinutes = world.data?.focus_minutes || 0;
  return {
    totalXp, level: progress.data?.level || levelForXp(totalXp), journeyMinutes, stage: world.data?.stage || stageForMinutes(journeyMinutes),
    sessionCount: count.count ?? sessions.length, focusSeconds: sessions.reduce((sum, s) => sum + s.seconds, 0), sessions,
  };
}

export async function startFocusSession(client: SupabaseClient, plannedSeconds: number, taskId: string | null = null): Promise<string> {
  const { data, error } = await client.rpc("start_focus_session", { p_planned_seconds: plannedSeconds, p_task_id: taskId });
  if (error) throw error;
  return data as string;
}

export async function setSessionGalaxyKind(client: SupabaseClient, sessionId: string, kind: string) {
  const { error } = await client.rpc("set_session_galaxy_kind", { p_session: sessionId, p_kind: kind });
  if (error) throw error;
}

export async function completeFocusSession(client: SupabaseClient, sessionId: string): Promise<Record<string, unknown>> {
  const { data, error } = await client.rpc("complete_focus_session", { p_session_id: sessionId });
  if (error) throw error;
  return (data || {}) as Record<string, unknown>;
}

const toTask = (row: { id: string; title: string; priority: Task["priority"]; completed: boolean; completed_at: string | null }): Task =>
  ({ id: row.id, title: row.title, priority: row.priority, done: row.completed, completedAt: row.completed_at });

export async function fetchTasks(client: SupabaseClient, userId: string) {
  const { data, error } = await client.from("tasks").select("id,title,priority,completed,completed_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return (data || []).map(toTask);
}

export async function insertTask(client: SupabaseClient, userId: string, title: string) {
  const { data, error } = await client.from("tasks").insert({ user_id: userId, title }).select("id,title,priority,completed,completed_at").single();
  if (error) throw error;
  return toTask(data);
}

export async function setTaskDone(client: SupabaseClient, id: string, done: boolean) {
  const { error } = await client.from("tasks").update({ completed: done, completed_at: done ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

export async function deleteTask(client: SupabaseClient, id: string) {
  const { error } = await client.from("tasks").delete().eq("id", id);
  if (error) throw error;
}

export async function listGroups(client: SupabaseClient): Promise<GroupSummary[]> {
  const { data, error } = await client.rpc("list_groups");
  if (error) throw error;
  return ((data || []) as GroupSummary[]).map(g => ({ ...g, member_count: Number(g.member_count), focusing_count: Number(g.focusing_count) }));
}

export async function createGroup(client: SupabaseClient, name: string, secret: boolean): Promise<{ id: string; invite_code: string }> {
  const { data, error } = await client.rpc("create_group", { p_name: name, p_secret: secret });
  if (error) throw error;
  return data as { id: string; invite_code: string };
}

/** Join any group (public or secret) with its invite code. */
export async function joinGroupByCode(client: SupabaseClient, code: string): Promise<{ id: string; name: string }> {
  const { data, error } = await client.rpc("join_group_by_code", { p_code: code });
  if (error) throw error;
  return data as { id: string; name: string };
}

export async function joinGroup(client: SupabaseClient, userId: string, groupId: string) {
  const { error } = await client.from("group_members").insert({ group_id: groupId, user_id: userId });
  if (error) throw error;
}

export async function leaveGroup(client: SupabaseClient, userId: string, groupId: string) {
  const { error } = await client.from("group_members").delete().eq("group_id", groupId).eq("user_id", userId);
  if (error) throw error;
}

export async function fetchRoomMembers(client: SupabaseClient, groupId: string): Promise<RoomMember[]> {
  const { data, error } = await client.rpc("group_room_members", { p_group_id: groupId });
  if (error) throw error;
  return ((data || []) as RoomMember[]).map(m => ({ ...m, today_seconds: m.today_seconds === null ? null : Number(m.today_seconds) }));
}

export async function fetchRoomMessages(client: SupabaseClient, groupId: string): Promise<RoomMessage[]> {
  const { data, error } = await client.from("group_messages").select("id,user_id,body,created_at").eq("group_id", groupId)
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw error;
  return (data || []).reverse();
}

export async function sendRoomMessage(client: SupabaseClient, userId: string, groupId: string, body: string): Promise<RoomMessage> {
  const { data, error } = await client.from("group_messages").insert({ group_id: groupId, user_id: userId, body }).select("id,user_id,body,created_at").single();
  if (error) throw error;
  return data;
}

export async function setRoomPresence(client: SupabaseClient, userId: string, groupId: string, status: RoomStatus) {
  const { error } = await client.from("room_presence").upsert({ group_id: groupId, user_id: userId, status, updated_at: new Date().toISOString() });
  if (error) throw error;
}




export async function cancelFocusSession(client: SupabaseClient, sessionId: string) {
  const { error } = await client.rpc("cancel_focus_session", { p_session_id: sessionId });
  if (error) throw error;
}
