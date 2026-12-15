import { describe, expect, it } from "vitest";
import { makeDb } from "../supabase/functions/_shared/pgdb.ts";

const rec = (rows: Record<string, unknown>[] = [], fail?: { code: string; message: string }) => { const calls: { text: string; params: unknown[] }[] = []; return { calls, db: makeDb(async (text, params) => { calls.push({ text, params }); if (fail) throw Object.assign(new Error(fail.message), { code: fail.code }); return rows; }) }; };

describe("pgdb adapter builds correct SQL", () => {
  it("select with filters/order/limit", async () => {
    const r = rec([{ a: 1 }]); const x = await r.db.from("trades").select("*").in("status", ["open", "pending"]).eq("symbol", "AAA").gte("entry_session", "2026-12-14").order("created_at", { ascending: false }).limit(5);
    expect(r.calls[0].text).toBe("select * from trades where status = any($1) and symbol = $2 and entry_session >= $3 order by created_at desc limit 5"); expect(r.calls[0].params).toEqual([["open", "pending"], "AAA", "2026-12-14"]); expect(x.data).toEqual([{ a: 1 }]);
  });
  it("head count", async () => { const r = rec([{ c: 3 }]); const x = await r.db.from("decisions").select("id", { count: "exact", head: true }).eq("event_id", 7); expect(x.count).toBe(3); expect(r.calls[0].text).toBe("select count(*)::int as c from decisions where event_id = $1"); });
  it("contains + not null", async () => { const r = rec(); await r.db.from("events").select("source,url").contains("symbols", ["AAA"]).gte("published_at", "x").neq("id", 1); expect(r.calls[0].text).toContain("symbols @> $1::text[]"); const r2 = rec(); await r2.db.from("freshness").select("source").not("last_error", "is", null); expect(r2.calls[0].text).toContain("last_error is not null"); });
  it("insert serialises json but keeps text[] arrays", async () => { const r = rec([{ id: 1 }]); const x = await r.db.from("events").insert({ symbols: ["A", "B"], raw: { k: 1 }, headline: "h" }).select("id").single(); expect(r.calls[0].text).toBe("insert into events (symbols, raw, headline) values ($1, $2, $3) returning id"); expect(r.calls[0].params).toEqual([["A", "B"], '{"k":1}', "h"]); expect(x.data).toEqual({ id: 1 }); });
  it("upsert variants", async () => {
    const r = rec(); await r.db.from("heartbeat").upsert({ id: 1, ts: "t" }); expect(r.calls[0].text).toBe("insert into heartbeat (id, ts) values ($1, $2) on conflict (id) do update set ts = excluded.ts");
    await r.db.from("nav_snapshots").upsert({ ts: "t", nav: 1 }, { onConflict: "ts", ignoreDuplicates: true }); expect(r.calls[1].text).toContain("on conflict (ts) do nothing");
    await r.db.from("outbox").upsert({ key: "k", subject: "s" }, { onConflict: "key", ignoreDuplicates: true }); expect(r.calls[2].text).toContain("do nothing");
    await r.db.from("kv").upsert({ key: "cik_map", value: { A: 1 } }); expect(r.calls[3].text).toContain("on conflict (key) do update set value = excluded.value");
  });
  it("update with where numbering after set", async () => { const r = rec(); await r.db.from("trades").update({ status: "closed", pnl: 5 }).eq("decision_id", "d"); expect(r.calls[0].text).toBe("update trades set status = $1, pnl = $2 where decision_id = $3"); expect(r.calls[0].params).toEqual(["closed", 5, "d"]); });
  it("embed to-one relation via second query", async () => {
    let n = 0; const calls: string[] = []; const db = makeDb(async (t) => { calls.push(t); return n++ === 0 ? [{ id: "d1", event_id: 9, symbol: "A" }] : [{ id: 9, headline: "H" }]; });
    const x = await db.from("decisions").select("*, events(*)").eq("status", "pending"); expect(x.data[0].events).toEqual({ id: 9, headline: "H" }); expect(calls[1]).toBe("select * from events where id = any($1)");
    const y = await rec([{ id: "d", event_id: 1 }]).db.from("decisions").select("id,symbol,events(headline,url)").eq("id", "d").maybeSingle(); expect(y.error).toBeNull();
  });
  it("maps DB errors (unique violation) and dates", async () => {
    const e = await rec([], { code: "23505", message: "dup" }).db.from("job_runs").insert({ key: "k" }); expect(e.error?.code).toBe("23505");
    const d = await rec([{ ts: new Date("2026-12-15T00:00:00Z") }]).db.from("heartbeat").select("ts").eq("id", 1).maybeSingle(); expect(d.data.ts).toBe("2026-12-15T00:00:00.000Z");
  });
  it("rejects bad identifiers (no SQL injection through column names)", () => { expect(() => rec().db.from("trades; drop table x")).toThrow(); expect(() => rec().db.from("trades").eq("a b", 1)).toThrow(); });
  it("single() errors when not exactly one row", async () => { const x = await rec([]).db.from("trades").select("*").eq("decision_id", "x").single(); expect(x.error?.code).toBe("PGRST116"); });
});
