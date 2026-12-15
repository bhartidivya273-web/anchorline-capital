// deno-lint-ignore-file no-explicit-any
/** Minimal supabase-js-style query builder over any parameterised SQL runner (Neon HTTP driver in production). Only the subset the engine uses. */
export type Q = (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;
export interface Res { data: any; error: { code?: string; message: string } | null; count?: number | null }

const ID = /^[a-z_][a-z0-9_]*$/i;
const id = (s: string) => { if (!ID.test(s)) throw new Error(`bad identifier ${s}`); return s; };
const PK: Record<string, string> = { heartbeat: "id", config_state: "id", kv: "key" };
const REL: Record<string, Record<string, { table: string; fk: string; pk: string }>> = { decisions: { events: { table: "events", fk: "event_id", pk: "id" } } };
const ARRAY_COLS = new Set(["symbols"]);

function ser(k: string, v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (v !== null && typeof v === "object" && !(Array.isArray(v) && ARRAY_COLS.has(k))) return JSON.stringify(v);
  return v;
}
function norm(rows: Record<string, unknown>[]): Record<string, any>[] {
  return rows.map((r) => { const o: Record<string, any> = {}; for (const [k, v] of Object.entries(r)) o[k] = v instanceof Date ? v.toISOString() : v; return o; });
}
function splitTop(s: string): string[] {
  const out: string[] = []; let d = 0, cur = "";
  for (const ch of s) { if (ch === "(") d++; if (ch === ")") d--; if (ch === "," && d === 0) { out.push(cur.trim()); cur = ""; } else cur += ch; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

class Builder implements PromiseLike<Res> {
  private op: "select" | "insert" | "upsert" | "update" = "select";
  private cols = "*"; private head = false; private wantCount = false; private returning: string | null = null;
  private where: { sql: (n: number) => string; params: unknown[] }[] = [];
  private ord: string[] = []; private lim: number | null = null; private payload: any;
  private conflict: string | undefined; private ignoreDup = false; private mode: "single" | "maybe" | null = null;
  constructor(private q: Q, private table: string) { id(table); }

  select(cols = "*", opts: { count?: string; head?: boolean } = {}) {
    if (this.op === "select") { this.cols = cols; this.head = !!opts.head; this.wantCount = !!opts.count; } else this.returning = cols;
    return this;
  }
  insert(p: any) { this.op = "insert"; this.payload = p; return this; }
  upsert(p: any, o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) { this.op = "upsert"; this.payload = p; this.conflict = o.onConflict ?? PK[this.table]; this.ignoreDup = !!o.ignoreDuplicates; return this; }
  update(p: any) { this.op = "update"; this.payload = p; return this; }
  private f(sql: (n: number) => string, ...params: unknown[]) { this.where.push({ sql, params }); return this; }
  eq(c: string, v: unknown) { id(c); return this.f((n) => `${c} = $${n}`, ser(c, v)); }
  neq(c: string, v: unknown) { id(c); return this.f((n) => `${c} <> $${n}`, ser(c, v)); }
  gte(c: string, v: unknown) { id(c); return this.f((n) => `${c} >= $${n}`, v); }
  gt(c: string, v: unknown) { id(c); return this.f((n) => `${c} > $${n}`, v); }
  lt(c: string, v: unknown) { id(c); return this.f((n) => `${c} < $${n}`, v); }
  lte(c: string, v: unknown) { id(c); return this.f((n) => `${c} <= $${n}`, v); }
  in(c: string, v: unknown[]) { id(c); return this.f((n) => `${c} = any($${n})`, v); }
  contains(c: string, v: unknown[]) { id(c); return this.f((n) => `${c} @> $${n}::text[]`, v); }
  not(c: string, op: string, v: unknown) { id(c); if (op === "is" && v === null) return this.f(() => `${c} is not null`); throw new Error("unsupported not()"); }
  order(c: string, o: { ascending?: boolean } = {}) { id(c); this.ord.push(`${c} ${o.ascending === false ? "desc" : "asc"}`); return this; }
  limit(n: number) { this.lim = n; return this; }
  single() { this.mode = "single"; return this; }
  maybeSingle() { this.mode = "maybe"; return this; }

  private whereSql(start: number) {
    const ps: unknown[] = [];
    const parts = this.where.map((w) => { const s = w.sql(start + ps.length); ps.push(...w.params); return s; });
    return { sql: parts.length ? ` where ${parts.join(" and ")}` : "", ps };
  }
  /** Builds the statement; exposed for tests. */
  build(): { text: string; params: unknown[] } {
    const t = this.table;
    if (this.op === "select") {
      const w = this.whereSql(1);
      if (this.head) return { text: `select count(*)::int as c from ${t}${w.sql}`, params: w.ps };
      const all = splitTop(this.cols);
      const items = all.filter((x) => !/^\w+\(/.test(x));
      const fks = Object.values(REL[t] ?? {}).filter((r) => all.some((x) => x.startsWith(r.table + "("))).map((r) => r.fk);
      const base = items.length ? items.map((x) => (x === "*" ? "*" : id(x))) : ["*"];
      const cols = [...new Set([...base, ...fks])].join(", ");
      return { text: `select ${cols} from ${t}${w.sql}${this.ord.length ? ` order by ${this.ord.join(", ")}` : ""}${this.lim != null ? ` limit ${Number(this.lim)}` : ""}`, params: w.ps };
    }
    const ret = this.returning ? ` returning ${splitTop(this.returning).map((x) => (x === "*" ? "*" : id(x))).join(", ")}` : "";
    if (this.op === "update") {
      const keys = Object.keys(this.payload); const set = keys.map((k, i) => `${id(k)} = $${i + 1}`).join(", ");
      const w = this.whereSql(keys.length + 1);
      return { text: `update ${t} set ${set}${w.sql}${ret}`, params: [...keys.map((k) => ser(k, this.payload[k])), ...w.ps] };
    }
    const rows = Array.isArray(this.payload) ? this.payload : [this.payload]; const keys = Object.keys(rows[0]);
    const params: unknown[] = [];
    const vals = rows.map((r: any) => `(${keys.map((k) => { params.push(ser(k, r[k])); return `$${params.length}`; }).join(", ")})`).join(", ");
    let tail = "";
    if (this.op === "upsert") {
      const c = this.conflict ?? "id"; const up = keys.filter((k) => !c.split(",").includes(k));
      tail = this.ignoreDup || !up.length ? ` on conflict (${c}) do nothing` : ` on conflict (${c}) do update set ${up.map((k) => `${id(k)} = excluded.${k}`).join(", ")}`;
    }
    return { text: `insert into ${t} (${keys.map(id).join(", ")}) values ${vals}${tail}${ret}`, params };
  }
  private async run(): Promise<Res> {
    try {
      const { text, params } = this.build();
      let rows = norm(await this.q(text, params));
      if (this.op === "select" && this.head) return { data: null, error: null, count: Number(rows[0]?.c ?? 0) };
      if (this.op === "select") {
        const all = splitTop(this.cols);
        for (const [name, rel] of Object.entries(REL[this.table] ?? {})) {
          const em = all.find((x) => x.startsWith(name + "(")); if (!em) continue;
          const sub = em.slice(name.length + 1, -1) || "*";
          const ids = [...new Set(rows.map((r) => r[rel.fk]).filter((x) => x != null))];
          const subCols = sub === "*" ? "*" : [...new Set([...splitTop(sub), rel.pk])].map(id).join(", ");
          const relRows = ids.length ? norm(await this.q(`select ${subCols} from ${rel.table} where ${rel.pk} = any($1)`, [ids])) : [];
          rows = rows.map((r) => ({ ...r, [name]: relRows.find((x) => String(x[rel.pk]) === String(r[rel.fk])) ?? null }));
        }
      }
      if (this.mode) {
        if (this.mode === "single" && rows.length !== 1) return { data: null, error: { code: "PGRST116", message: `expected 1 row, got ${rows.length}` } };
        return { data: rows[0] ?? null, error: null };
      }
      return { data: this.op === "select" || this.returning ? rows : null, error: null, count: this.wantCount ? rows.length : null };
    } catch (e) { const x = e as { code?: string; message?: string }; return { data: null, error: { code: x.code, message: String(x.message ?? e) } }; }
  }
  then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, bad?: ((r: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.run().then(ok, bad);
  }
}
export const makeDb = (q: Q) => ({ from: (t: string) => new Builder(q, t) });
