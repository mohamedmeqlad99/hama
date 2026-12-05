// Daily reminder job (Vercel Cron, see vercel.json). Picks who to remind via the
// push_due_reminders RPC (authorised by CRON_SECRET) and sends Web Push messages.
import { createClient } from "@supabase/supabase-js";
import * as webpush from "web-push";
import { reminderMessage, ReminderKind } from "@/lib/push-messages";
import { VAPID_PUBLIC_KEY } from "@/lib/push";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("forbidden", { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, vapid = process.env.VAPID_PRIVATE_KEY;
  if (!url || !anon || !vapid) return Response.json({ error: "missing configuration" }, { status: 500 });
  webpush.setVapidDetails("https://hamma.site", VAPID_PUBLIC_KEY, vapid);
  const db = createClient(url, anon, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("push_due_reminders", { p_secret: secret });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const rows = (data || []) as { endpoint: string; p256dh: string; auth: string; kind: ReminderKind; streak: number; days: number | null; lang: string }[];
  let sent = 0, gone = 0, failed = 0;
  await Promise.all(rows.map(async r => {
    const msg = reminderMessage(r.kind, r.streak, r.days, r.lang);
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, JSON.stringify(msg), { TTL: 60 * 60 * 6 });
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) { gone++; await db.rpc("push_drop_subscription", { p_secret: secret, p_endpoint: r.endpoint }); }
      else failed++;
    }
  }));
  return Response.json({ devices: rows.length, sent, gone, failed });
}
