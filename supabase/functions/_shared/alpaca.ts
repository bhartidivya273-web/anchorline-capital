import { assertPaper } from "./guard.ts";

export interface Env { get(k: string): string | undefined }
export interface Order { id: string; client_order_id: string; symbol: string; side: string; status: string; qty: string; filled_qty: string; filled_avg_price: string | null; type: string; order_class?: string; legs?: Order[] | null; submitted_at?: string; filled_at?: string | null; limit_price?: string | null; stop_price?: string | null }
export interface Position { symbol: string; qty: string; avg_entry_price: string; current_price: string; market_value: string }

export class Alpaca {
  constructor(private base: string, private data: string, private key: string, private secret: string) {}
  static fromEnv(e: Env, prefix = ""): Alpaca {
    const base = e.get(`${prefix}ALPACA_BASE_URL`) ?? "https://paper-api.alpaca.markets";
    assertPaper(base, e.get(`${prefix}ALPACA_KEY_ID`));          // refuse to run otherwise
    return new Alpaca(base, e.get(`${prefix}ALPACA_DATA_URL`) ?? "https://data.alpaca.markets", e.get(`${prefix}ALPACA_KEY_ID`)!, e.get(`${prefix}ALPACA_SECRET`) ?? "");
  }
  private async req<T>(root: string, path: string, init: RequestInit = {}): Promise<T> {
    const r = await fetch(root + path, { ...init, headers: { "APCA-API-KEY-ID": this.key, "APCA-API-SECRET-KEY": this.secret, "content-type": "application/json", ...(init.headers ?? {}) } });
    const t = await r.text();
    if (!r.ok) throw Object.assign(new Error(`alpaca ${r.status} ${path}: ${t.slice(0, 200)}`), { status: r.status });
    return (t ? JSON.parse(t) : {}) as T;
  }
  clock = () => this.req<{ timestamp: string; is_open: boolean; next_open: string; next_close: string }>(this.base, "/v2/clock");
  calendar = (start: string, end: string) => this.req<{ date: string; open: string; close: string }[]>(this.base, `/v2/calendar?start=${start}&end=${end}`);
  account = () => this.req<{ cash: string; equity: string; last_equity: string; buying_power: string; portfolio_value: string; status: string }>(this.base, "/v2/account");
  positions = () => this.req<Position[]>(this.base, "/v2/positions");
  orders = (status = "open", limit = 100) => this.req<Order[]>(this.base, `/v2/orders?status=${status}&limit=${limit}&direction=desc&nested=true`);
  orderByClientId = (cid: string) => this.req<Order>(this.base, `/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(cid)}`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
  submit = (o: Record<string, unknown>) => this.req<Order>(this.base, "/v2/orders", { method: "POST", body: JSON.stringify(o) });
  cancel = (id: string) => this.req<unknown>(this.base, `/v2/orders/${id}`, { method: "DELETE" }).catch(() => null);
  asset = (s: string) => this.req<{ tradable: boolean; status: string; exchange: string; class: string; shortable: boolean }>(this.base, `/v2/assets/${s}`).catch(() => null);
  snapshots = (symbols: string[], feed = "iex") => symbols.length ? this.req<Record<string, { latestTrade?: { p: number }; latestQuote?: { ap: number; bp: number; t?: string }; dailyBar?: { c: number; v: number }; prevDailyBar?: { c: number; v: number } }>>(this.data, `/v2/stocks/snapshots?symbols=${symbols.join(",")}&feed=${feed}`) : Promise.resolve({});
  quotes = (symbol: string, startIso: string) => this.req<{ quotes?: { ap: number; bp: number; t: string }[] }>(this.data, `/v2/stocks/${encodeURIComponent(symbol)}/quotes?start=${encodeURIComponent(startIso)}&limit=100&feed=iex`).then((r) => r.quotes ?? []);
  bars = (symbols: string[], start: string) => this.req<{ bars: Record<string, { c: number; h: number; l: number; v: number; t: string }[]> }>(this.data, `/v2/stocks/bars?symbols=${symbols.join(",")}&timeframe=1Day&start=${start}&limit=1000&adjustment=raw&feed=sip`);
  news = (start: string, limit = 50) => this.req<{ news: { id: number; headline: string; summary: string; author: string; created_at: string; updated_at: string; url: string; symbols: string[]; source: string }[] }>(this.data, `/v1beta1/news?start=${encodeURIComponent(start)}&limit=${limit}&sort=desc&include_content=false`);
}
