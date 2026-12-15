// Deno-only mail transport: SMTP (465/TLS) via denomailer, minimal IMAP (993/TLS) over Deno.connectTls.
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import PostalMime from "postal-mime";
import type { MailPort } from "../_shared/engine.ts";

const enc = new TextEncoder(), dec = new TextDecoder();
class Imap {
  conn!: Deno.TlsConn; buf = new Uint8Array(0); n = 0;
  async open(host: string) { this.conn = await Deno.connectTls({ hostname: host, port: 993 }); await this.readLine(); }
  private async fill() { const b = new Uint8Array(65536); const k = await this.conn.read(b); if (k === null) throw new Error("IMAP closed"); const m = new Uint8Array(this.buf.length + k); m.set(this.buf); m.set(b.subarray(0, k), this.buf.length); this.buf = m; }
  private async readLine(): Promise<string> { for (;;) { const i = this.buf.indexOf(10); if (i >= 0) { const l = dec.decode(this.buf.subarray(0, i)).replace(/\r$/, ""); this.buf = this.buf.subarray(i + 1); return l; } await this.fill(); } }
  private async readBytes(k: number): Promise<Uint8Array> { while (this.buf.length < k) await this.fill(); const o = this.buf.slice(0, k); this.buf = this.buf.subarray(k); return o; }
  /** Sends a command, returns untagged lines and literals until the tagged completion. */
  async cmd(c: string): Promise<{ lines: string[]; literals: Uint8Array[] }> {
    const tag = `A${++this.n}`; await this.conn.write(enc.encode(`${tag} ${c}\r\n`));
    const lines: string[] = [], literals: Uint8Array[] = [];
    for (;;) {
      const l = await this.readLine();
      if (l.startsWith(`${tag} `)) { if (!l.startsWith(`${tag} OK`)) throw new Error(`IMAP ${c.split(" ")[0]}: ${l}`); return { lines, literals }; }
      const m = l.match(/\{(\d+)\}$/);
      if (m) { literals.push(await this.readBytes(Number(m[1]))); lines.push(l); const rest = await this.readLine(); lines.push(rest); } else lines.push(l);
    }
  }
  close() { try { this.conn.close(); } catch { /* ignore */ } }
}

export function makeMail(env: { get(k: string): string | undefined }): MailPort | undefined {
  const user = env.get("MAIL_ADDRESS"), pass = env.get("MAIL_APP_PASSWORD");
  if (!user || !pass) return undefined;
  const allow = (env.get("REPORT_TO") ?? "squad_1@pg27.mesaschool.co").toLowerCase().trim(); // only the assignment channel is ever read
  const smtpHost = env.get("SMTP_HOST") ?? "smtp.gmail.com", imapHost = env.get("IMAP_HOST") ?? "imap.gmail.com";
  return {
    async send(to, subject, text, html) {
      const c = new SMTPClient({ connection: { hostname: smtpHost, port: 465, tls: true, auth: { username: user, password: pass } } });
      try { await c.send({ from: user, to, subject, content: text, html: html ?? undefined }); } finally { await c.close(); }
    },
    async fetchUnseen() {
      const im = new Imap();
      try {
        await im.open(imapHost);
        await im.cmd(`LOGIN "${user}" "${pass.replace(/(["\\])/g, "\\$1")}"`);
        await im.cmd("SELECT INBOX");
        const s = await im.cmd(`UID SEARCH UNSEEN FROM "${allow.replace(/["\\\r\n]/g, "")}"`);
        const uids = (s.lines.find((l) => l.startsWith("* SEARCH")) ?? "").split(" ").slice(2).filter(Boolean).slice(0, 10);
        const out = [];
        for (const uid of uids) {
          const f = await im.cmd(`UID FETCH ${uid} (BODY.PEEK[])`);
          const raw = f.literals[0]; if (!raw) continue;
          const p = await PostalMime.parse(raw);
          if ((p.from?.address ?? "").toLowerCase() !== allow) continue; // not the assignment channel: left untouched, unread and unstored
          const h = (k: string) => p.headers.find((x) => x.key === k)?.value ?? null;
          out.push({ messageId: p.messageId ?? `uid-${uid}-${Date.now()}`, from: p.from?.address ?? "", replyTo: p.replyTo?.[0]?.address ?? null, subject: p.subject ?? "", body: p.text ?? "", authResults: h("authentication-results"), autoSubmitted: !!h("auto-submitted") && h("auto-submitted") !== "no", precedence: h("precedence") });
          await im.cmd(`UID STORE ${uid} +FLAGS (\\Seen)`);
        }
        await im.cmd("LOGOUT").catch(() => null);
        return out;
      } finally { im.close(); }
    },
  };
}
