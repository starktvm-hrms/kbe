// Lets a portal admin add people, change roles, reset passwords and remove access.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const ROLES = ["viewer", "editor", "admin"];
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: { user } } = await db.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer /, ""));
  if (!user) return out({ error: "Sign in first." }, 401);
  const { data: me } = await db.from("members").select("role").eq("user_id", user.id).maybeSingle();
  if (me?.role !== "admin") return out({ error: "Only an admin can manage people." }, 403);
  const { action, email, password, role, user_id } = await req.json().catch(() => ({}));
  if (action === "add") {
    if (!ROLES.includes(role) || typeof email !== "string" || typeof password !== "string" || password.length < 10) return out({ error: "Enter an email, a role and a password of at least 10 characters." }, 400);
    const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) return out({ error: error.message }, 400);
    const { error: e } = await db.from("members").insert({ user_id: data.user.id, email: data.user.email, role });
    if (e) { await db.auth.admin.deleteUser(data.user.id); return out({ error: "Could not add this person." }, 500); }
    return out({ ok: true });
  }
  const { data: target } = await db.from("members").select("user_id").eq("user_id", String(user_id)).maybeSingle();
  if (!target) return out({ error: "Person not found." }, 404);
  if (action === "password") {
    if (typeof password !== "string" || password.length < 10) return out({ error: "Use at least 10 characters." }, 400);
    const { error } = await db.auth.admin.updateUserById(user_id, { password });
    return error ? out({ error: error.message }, 400) : out({ ok: true });
  }
  if (user_id === user.id) return out({ error: "Ask another admin to change your own access." }, 400);
  if (action === "role" && ROLES.includes(role)) {
    const { error } = await db.from("members").update({ role }).eq("user_id", user_id);
    return error ? out({ error: "Could not change the role." }, 500) : out({ ok: true });
  }
  if (action === "remove") {
    const { error } = await db.auth.admin.deleteUser(user_id);
    return error ? out({ error: error.message }, 400) : out({ ok: true });
  }
  return out({ error: "Unknown action." }, 400);
});
