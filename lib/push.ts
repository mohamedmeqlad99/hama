// Browser side of push notifications: subscribe this device, preferences, and
// local "session finished" notifications. Server sending: app/api/cron/reminders.
import type { SupabaseClient } from "@supabase/supabase-js";
import { PushMessage } from "./push-messages";

export const VAPID_PUBLIC_KEY = "BIo007waZETYW5tiUT9uyO0ab60UA9xlm0h39e0JPKF-0hpD9oW990LbqWlVtIZWWM2AdMgxh9Qdlj7D5niL6DY";
export const SESSIONS_PREF_KEY = "hama.notify.sessions";

export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const keyBytes = (b64: string) => { const p = "=".repeat((4 - b64.length % 4) % 4); const raw = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, c => c.charCodeAt(0)); };

async function registration() { return (await navigator.serviceWorker.getRegistration()) || navigator.serviceWorker.register("/sw.js"); }

export async function currentSubscription() {
  if (!pushSupported()) return null;
  return (await registration()).pushManager.getSubscription();
}

/** Asks permission (if needed), subscribes this device and saves it. */
export async function enablePush(client: SupabaseClient) {
  if (!pushSupported()) throw new Error("unsupported");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission);
  const reg = await registration();
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
  const json = sub.toJSON();
  const { error } = await client.rpc("save_push_subscription", { p_endpoint: sub.endpoint, p_p256dh: json.keys?.p256dh, p_auth: json.keys?.auth, p_user_agent: navigator.userAgent });
  if (error) throw error;
}

export async function disablePush(client: SupabaseClient) {
  const sub = await currentSubscription();
  if (!sub) return;
  await client.rpc("delete_push_subscription", { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}

export interface NotifyPrefs { reminders: boolean; sessions: boolean; devices: number }
export async function getNotifyPrefs(client: SupabaseClient): Promise<NotifyPrefs> {
  const { data, error } = await client.rpc("my_notification_prefs");
  if (error) throw error;
  return data as NotifyPrefs;
}
export async function setNotifyPrefs(client: SupabaseClient, prefs: { reminders: boolean; sessions: boolean }) {
  const { error } = await client.rpc("set_notification_prefs", { p_prefs: prefs });
  if (error) throw error;
  try { localStorage.setItem(SESSIONS_PREF_KEY, prefs.sessions ? "1" : "0"); } catch {}
}

/** Shows a notification from this device (no server), e.g. when a session ends. */
export async function showLocalNotification(msg: PushMessage) {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  try { if (localStorage.getItem(SESSIONS_PREF_KEY) === "0" && msg.tag === "hama-session") return false; } catch {}
  const reg = await registration();
  await reg.showNotification(msg.title, { body: msg.body, tag: msg.tag, icon: "/icon-192.png", badge: "/icon-192.png", data: { url: msg.url } });
  return true;
}
