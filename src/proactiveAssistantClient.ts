import type { SupabaseClient } from "@supabase/supabase-js";

export const DAILY_REVIEW_CONVERSATION_ID = "navopath-daily-review";

let sharedClient: SupabaseClient | null = null;

/** Share the planner's authenticated Supabase client (including desktop session storage and proxy). */
export function configureProactiveAssistantClient(value: SupabaseClient | null) {
  sharedClient = value;
}

export function getSharedProactiveAssistantClient(): SupabaseClient | null {
  return sharedClient;
}
