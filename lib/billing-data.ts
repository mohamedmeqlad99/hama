// Manual premium payments (InstaPay / wallet / bank transfer, approved by an
// admin). Rules live in supabase/migrations/20261208120000_manual_payments.sql.
import type { SupabaseClient } from "@supabase/supabase-js";

export type PremiumPlan = "monthly" | "yearly" | "lifetime";
export type PayMethod = "instapay" | "wallet" | "bank" | "other";
export interface BillingConfig { monthly_price: number; yearly_price: number; lifetime_price: number; currency: string; instapay: string; wallet: string; bank: string; instructions: string }
export interface PremiumRequest { id: number; plan: PremiumPlan; method: PayMethod; amount: number; reference: string; note: string | null; status: "pending" | "approved" | "rejected"; admin_note: string | null; created_at: string; decided_at: string | null }
export interface AdminPremiumRequest extends PremiumRequest { user_id: string; email: string | null; username: string | null; display_name: string | null; is_premium: boolean; premium_until: string | null }

export async function getBillingConfig(c: SupabaseClient): Promise<BillingConfig | null> {
  const { data, error } = await c.from("billing_config").select("monthly_price,yearly_price,lifetime_price,currency,instapay,wallet,bank,instructions").maybeSingle();
  if (error) throw error;
  return data ? { ...data, monthly_price: Number(data.monthly_price), yearly_price: Number(data.yearly_price), lifetime_price: Number(data.lifetime_price) || 0 } as BillingConfig : null;
}

export async function myPremiumRequests(c: SupabaseClient, userId: string): Promise<PremiumRequest[]> {
  const { data, error } = await c.from("premium_requests").select("id,plan,method,amount,reference,note,status,admin_note,created_at,decided_at")
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(20);
  if (error) throw error;
  return (data || []).map(r => ({ ...r, amount: Number(r.amount) })) as PremiumRequest[];
}

async function rpc<T>(c: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
export const requestPremium = (c: SupabaseClient, plan: PremiumPlan, method: PayMethod, amount: number, reference: string, note: string) =>
  rpc<number>(c, "request_premium", { p_plan: plan, p_method: method, p_amount: amount, p_reference: reference, p_note: note || null });
export const cancelPremiumRequest = (c: SupabaseClient, id: number) => rpc<void>(c, "cancel_premium_request", { p_id: id });
export const adminPremiumRequests = (c: SupabaseClient, status: "pending" | "approved" | "rejected" | "" = "pending") =>
  rpc<AdminPremiumRequest[]>(c, "admin_premium_requests", { p_status: status });
export const adminDecidePremiumRequest = (c: SupabaseClient, id: number, approve: boolean, days: number | null, note: string) =>
  rpc<void>(c, "admin_decide_premium_request", { p_id: id, p_approve: approve, p_days: days, p_note: note || null });
export const adminSetBillingConfig = (c: SupabaseClient, config: Partial<BillingConfig>) => rpc<void>(c, "admin_set_billing_config", { p_config: config });
