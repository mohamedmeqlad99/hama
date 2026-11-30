import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Captured before createClient: the client strips auth tokens from the URL
// (and may emit PASSWORD_RECOVERY) before React has subscribed.
export const initialAuthUrl = typeof window === "undefined" ? { hash: "", search: "" } : { hash: window.location.hash, search: window.location.search };

export const supabase = url && anonKey ? createClient(url, anonKey) : null;
