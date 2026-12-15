import { createClient } from "@supabase/supabase-js";
import { Engine } from "../_shared/engine.ts";
import { Alpaca } from "../_shared/alpaca.ts";
import { makeMail } from "./mail.ts";

const env = { get: (k: string) => Deno.env.get(k) };
Deno.serve(async () => {
  const db = createClient(env.get("SUPABASE_URL")!, env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    const alp = Alpaca.fromEnv(env);                       // throws PAPER_GUARD unless paper host + non-live key id
    const eng = new Engine({ db, alp, env, now: () => new Date(), mail: makeMail(env) });
    // min interval lock: one tick at a time (cron fires every minute)
    const { data: hb } = await db.from("heartbeat").select("ts,note").eq("id", 1).maybeSingle();
    if (hb?.note === "running" && Date.now() - new Date(hb.ts).getTime() < 100000) return Response.json({ skipped: "previous tick still running" });
    await db.from("heartbeat").upsert({ id: 1, ts: new Date().toISOString(), note: "running" });
    try { const out = await eng.tick(); return Response.json(out); } finally { await db.from("heartbeat").upsert({ id: 1, ts: new Date().toISOString(), note: "idle" }); }
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    await db.from("freshness").upsert({ source: "tick", last_error: msg.slice(0, 300), last_error_at: new Date().toISOString() }, { onConflict: "source" });
    return Response.json({ error: msg }, { status: msg.startsWith("PAPER_GUARD") || msg.startsWith("CONFIG_FROZEN") ? 500 : 200 });
  }
});
