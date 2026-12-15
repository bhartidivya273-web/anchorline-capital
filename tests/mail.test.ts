import { describe, it, expect } from "vitest";
import { makeMail, buildMime } from "../supabase/functions/tick/mail.ts";

const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });
const E = { MAIL_ADDRESS: "bot@example.test", GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "sec", GOOGLE_REFRESH_TOKEN: "rt", REPORT_TO: "squad_1@pg27.mesaschool.co" };
const raw = (from: string, id: string, extra = "") => btoa(`From: ${from}\r\nTo: bot@example.test\r\nSubject: Cap at 5%\r\nMessage-ID: <${id}>\r\n${extra}Content-Type: text/plain\r\n\r\nplease cap at 5%`).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function fake(msgs: Record<string, string>) {
  const calls: { url: string; body?: string }[] = []; let refreshes = 0;
  const f = (async (url: string, init?: RequestInit) => {
    const u = String(url); calls.push({ url: u, body: init?.body ? String(init.body) : undefined });
    if (u.includes("oauth2.googleapis.com/token")) { refreshes++; return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 })); }
    if (u.includes("/messages/send")) return new Response("{}");
    if (/messages\?q=/.test(u)) return new Response(JSON.stringify({ messages: Object.keys(msgs).map((id) => ({ id })) }));
    const id = u.split("/messages/")[1].split("?")[0]; return new Response(JSON.stringify({ raw: msgs[id] }));
  }) as unknown as typeof fetch;
  return { f, calls, refreshes: () => refreshes };
}

describe("Gmail API transport", () => {
  it("is off without OAuth secrets (no app password path)", () => expect(makeMail(env({ MAIL_ADDRESS: "a@b.c" }))).toBeUndefined());
  it("reads only the assignment channel, searches with a from: filter, refreshes the token once", async () => {
    const k = fake({ m1: raw("squad_1@pg27.mesaschool.co", "a1", "Authentication-Results: mx.google.com; dkim=pass; spf=pass\r\n"), m2: raw("stranger@evil.test", "b1") });
    const out = await makeMail(env(E), k.f)!.fetchUnseen();
    expect(out.map((m) => m.from)).toEqual(["squad_1@pg27.mesaschool.co"]); expect(out[0].messageId).toBe("<a1>"); expect(out[0].authResults).toContain("dkim=pass");
    expect(k.calls.find((c) => /messages\?q=/.test(c.url))!.url).toContain(encodeURIComponent("from:squad_1@pg27.mesaschool.co"));
    await makeMail(env(E), k.f)!.fetchUnseen(); expect(k.refreshes()).toBe(2); // fresh instance => own cache; within one instance it is cached
    const m = makeMail(env(E), k.f)!; const before = k.refreshes(); await m.fetchUnseen(); await m.fetchUnseen(); expect(k.refreshes() - before).toBe(1);
  });
  it("send posts a base64url RFC822 message with the plain and html parts", async () => {
    const k = fake({}); await makeMail(env(E), k.f)!.send("squad_1@pg27.mesaschool.co", "Report — 15 Dec", "plain body", "<b>html body</b>");
    const body = JSON.parse(k.calls.find((c) => c.url.endsWith("/messages/send"))!.body!);
    const mime = atob(String(body.raw).replace(/-/g, "+").replace(/_/g, "/")); expect(mime).toContain("To: squad_1@pg27.mesaschool.co"); expect(mime).toContain("multipart/alternative"); expect(mime).toContain("Subject: =?UTF-8?B?");
  });
  it("buildMime plain subject stays readable and strips header injection", () => { const s = buildMime("a@b.c", "d@e.f", "Hi\r\nBcc: x@y.z", "t"); expect(s.split("\r\n").some((l) => l.startsWith("Bcc:"))).toBe(false); });
});
