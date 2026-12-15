/** Paper-only guard (non-negotiable #1). Throws unless the broker host is the paper host and the key id is not a live key. */
const PAPER_HOST = "paper-api.alpaca.markets";
export function assertPaper(baseUrl: string | undefined, keyId: string | undefined): void {
  if (!baseUrl) throw new Error("PAPER_GUARD: ALPACA_BASE_URL missing");
  let host: string;
  try { host = new URL(baseUrl).host; } catch { throw new Error("PAPER_GUARD: ALPACA_BASE_URL invalid"); }
  if (host !== PAPER_HOST) throw new Error(`PAPER_GUARD: broker host must be ${PAPER_HOST}`);
  if (!keyId) throw new Error("PAPER_GUARD: ALPACA_KEY_ID missing");
  if (keyId.startsWith("AK")) throw new Error("PAPER_GUARD: key id looks like a live key");
}
