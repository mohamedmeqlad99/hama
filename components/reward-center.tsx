"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { RewardEvent, rewardEventsAfter } from "@/lib/progression-data";
import { describeEvent } from "@/components/achievements-page";
import { LevelBadge } from "@/components/game-ui";

const POLL_MS = 60_000;
const cursorKey = (userId: string) => `hama.rewards.cursor.${userId}`;
const readCursor = (userId: string) => { try { const v = localStorage.getItem(cursorKey(userId)); return v === null ? null : Number(v); } catch { return null; } };

/** Remember events as seen (e.g. ones already shown in the focus summary) so they don't toast again. */
export function markRewardsSeen(userId: string, maxId: number) {
  try { if ((readCursor(userId) ?? 0) < maxId) localStorage.setItem(cursorKey(userId), String(maxId)); } catch {}
}

/**
 * Reward toasts: achievements, level-ups, quests, unlocks and bonus XP.
 * Polls the server feed (my_reward_events) after actions (`pulse` changes) and
 * once a minute. Nothing here grants rewards — it only shows what the server
 * already recorded.
 */
export function RewardCenter({ lang, userId, pulse, paused, onNewEvents }: { lang: Language; userId: string | null; pulse: number; paused: boolean; onNewEvents: () => void }) {
  const [queue, setQueue] = useState<RewardEvent[]>([]);
  const busy = useRef(false);

  const check = useCallback(async () => {
    const client = supabase;
    if (!client || !userId || busy.current) return;
    busy.current = true;
    try {
      const cursor = readCursor(userId);
      const events = await rewardEventsAfter(client, cursor ?? 0);
      if (!events.length) return;
      markRewardsSeen(userId, events[events.length - 1].id);
      // First visit on this device: start from now instead of replaying history.
      if (cursor === null) return;
      const shown = events.filter(e => e.kind !== "focus");
      if (shown.length) setQueue(q => [...q, ...shown].slice(-12));
      onNewEvents();
    } catch { /* feed is best-effort */ } finally { busy.current = false; }
  }, [userId, onNewEvents]);

  useEffect(() => {
    const id = setTimeout(() => void check(), pulse ? 900 : 0);
    return () => clearTimeout(id);
  }, [check, pulse]);
  useEffect(() => {
    const id = setInterval(() => void check(), POLL_MS);
    return () => clearInterval(id);
  }, [check]);

  const dismiss = (id: number) => setQueue(q => q.filter(e => e.id !== id));
  const visible = paused ? [] : queue.slice(0, 3);

  const first = visible[0];
  const firstId = first?.id ?? null;
  const firstBig = first ? first.kind === "level_up" || ["epic", "legendary"].includes(String(first.data.rarity)) : false;
  useEffect(() => {
    if (firstId === null) return;
    const id = setTimeout(() => dismiss(firstId), firstBig ? 9000 : 6000);
    return () => clearTimeout(id);
  }, [firstId, firstBig]);

  if (!visible.length) return null;
  const ar = lang === "ar";
  return <div className="reward-toasts" role="status" aria-live="polite">
    {visible.map(e => {
      const d = describeEvent(e, lang);
      const rarity = String(e.data.rarity || "");
      return <div key={e.id} className={`reward-toast k-${e.kind} ${rarity ? `r-${rarity}` : ""}`}>
        <span className="rt-shine" aria-hidden="true"/>
        <span className="rt-icon">{e.kind === "level_up" ? <LevelBadge level={Number(e.data.level)} /> : <d.icon size={20}/>}</span>
        <div className="rt-text"><small>{e.kind === "achievement" ? (ar ? "إنجاز جديد" : "Achievement unlocked") : e.kind === "unlock" ? (ar ? "مكافأة جديدة" : "New reward") : d.sub}</small><b>{d.title}</b></div>
        {e.xp > 0 && <span className="rt-xp" dir="ltr">+{e.xp} XP</span>}
        <button onClick={() => dismiss(e.id)} aria-label={ar ? "إغلاق" : "Dismiss"}><X size={14}/></button>
      </div>;
    })}
    {queue.length > 3 && <p className="rt-more">{ar ? `+${queue.length - 3} أخرى` : `+${queue.length - 3} more`}</p>}
  </div>;
}
