// Deno-only mail transport over the Gmail API (OAuth2 refresh token, scopes gmail.readonly + gmail.send). No passwords.
import PostalMime from "postal-mime";
import type { MailPort } from "../_shared/engine.ts";

const enc = new TextEncoder();
const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const b64url = (u: Uint8Array) => b64(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) => { const t = atob(s.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(t, (c) => c.charCodeAt(0)); };
const hdr = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s.replace(/[\r\n]/g, " ") : `=?UTF-8?B?${b64(enc.encode(s.replace(/[\r\n]/g, " ")))}?=`;
const wrap = (s: string) => s.replace(/(.{76})/g, "$1\r\n");

export function buildMime(from: string, to: string, subject: string, text: string, html?: string | null): string {
  const base = [`From: ${from}`, `To: ${to}`, `Subject: ${hdr(subject)}`, "MIME-Version: 1.0", "Auto-Submitted: auto-generated", "Precedence: bulk"];
  if (!html) return [...base, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", wrap(b64(enc.encode(text)))].join("\r\n");
  const bd = `=_al_${crypto.randomUUID()}`;
  const part = (type: string, body: string) => [`--${bd}`, `Content-Type: ${type}; charset="UTF-8"`, "Content-Transfer-Encoding: base64", "", wrap(b64(enc.encode(body)))].join("\r\n");
  return [...base, `Content-Type: multipart/alternative; boundary="${bd}"`, "", part("text/plain", text), part("text/html", html), `--${bd}--`, ""].join("\r\n");
}

export function makeMail(env: { get(k: string): string | undefined }, fetchFn: typeof fetch = fetch): MailPort | undefined {
  const user = env.get("MAIL_ADDRESS")?.trim(), cid = env.get("GOOGLE_CLIENT_ID")?.trim(), sec = env.get("GOOGLE_CLIENT_SECRET")?.trim(), rt = env.get("GOOGLE_REFRESH_TOKEN")?.trim();
  if (!user || !cid || !sec || !rt) return undefined;
  const allow = (env.get("REPORT_TO") ?? "squad_1@pg27.mesaschool.co").toLowerCase().trim(); // only the assignment channel is ever read
  let tok: { v: string; exp: number } | null = null;
  const token = async () => {
    if (tok && tok.exp > Date.now() + 60_000) return tok.v;
    const r = await fetchFn("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: cid, client_secret: sec, refresh_token: rt, grant_type: "refresh_token" }) });
    const j = await r.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!r.ok || !j.access_token) throw new Error(`gmail token refresh failed: ${j.error ?? r.status} ${j.error_description ?? ""}`.trim());
    tok = { v: j.access_token, exp: Date.now() + (j.expires_in ?? 3000) * 1000 }; return tok.v;
  };
  const api = async (path: string, init: RequestInit = {}) => {
    const r = await fetchFn(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { ...init, headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json", ...(init.headers ?? {}) } });
    if (!r.ok) throw new Error(`gmail api ${path.split("?")[0]} ${r.status}: ${(await r.text()).slice(0, 160)}`);
    return r.json();
  };
  return {
    async send(to, subject, text, html) {
      await api("messages/send", { method: "POST", body: JSON.stringify({ raw: b64url(enc.encode(buildMime(user, to, subject, text, html))) }) });
    },
    async fetchUnseen() {
      // readonly scope cannot mark mail read, so the same recent authorised messages are listed each cycle; the engine de-duplicates on Message-ID.
      const q = encodeURIComponent(`from:${allow} in:inbox newer_than:3d`);
      const list = await api(`messages?q=${q}&maxResults=10`) as { messages?: { id: string }[] };
      const out = [];
      for (const { id } of list.messages ?? []) {
        const m = await api(`messages/${id}?format=raw`) as { raw?: string };
        if (!m.raw) continue;
        const p = await PostalMime.parse(unb64url(m.raw));
        if ((p.from?.address ?? "").toLowerCase() !== allow) continue; // not the assignment channel: never stored or processed
        const h = (k: string) => p.headers.find((x) => x.key === k)?.value ?? null;
        out.push({ messageId: p.messageId ?? `gmail-${id}`, from: p.from?.address ?? "", replyTo: p.replyTo?.[0]?.address ?? null, subject: p.subject ?? "", body: p.text ?? "", authResults: h("authentication-results"), autoSubmitted: !!h("auto-submitted") && h("auto-submitted") !== "no", precedence: h("precedence") });
      }
      return out;
    },
  };
}
