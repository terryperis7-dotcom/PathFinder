/* Boots a Supabase client inside an edge function.
 *
 * Two clients exist and they are not interchangeable:
 *
 *   admin     service_role key — bypasses RLS, can write `payments`. Never leaves
 *             the function.
 *   asUser    the caller's own JWT — RLS applies, so it can only read what that
 *             learner or tutor may read.
 */
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

export function serviceKey(): string {
  /* Supabase injects this into every function; the older name is kept for
     projects created before the rename. */
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SERVICE_ROLE_KEY") || "";
}

export function admin(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = serviceKey();
  if (!url || !key) throw new Error("The function is missing SUPABASE_URL or the service role key");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function userClient(jwt: string): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  if (!url || !anon) throw new Error("The function is missing SUPABASE_URL or the anon key");
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + jwt } },
  });
}

export function bearer(req: Request): string {
  const h = req.headers.get("Authorization") || "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : "";
}

/** The caller, or null. Uses the auth server, so a forged JWT cannot pass. */
export async function caller(req: Request): Promise<{ id: string; email?: string } | null> {
  const jwt = bearer(req);
  if (!jwt) return null;
  const { data, error } = await admin().auth.getUser(jwt);
  if (error || !data?.user) return null;
  return { id: data.user.id, email: data.user.email };
}
