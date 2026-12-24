// Loaded before the bot in bot-e2e.mjs: every call to Discord goes to the local stand-in instead.
const real = globalThis.fetch;
globalThis.fetch = (u, o) => {
  const m = /^https:\/\/discord\.com\/api\/webhooks\/(\d+)\//.exec(String(u));
  if (m) return real("http://127.0.0.1:8123/discord/" + m[1], o);
  if (!/^http:\/\/127\.0\.0\.1/.test(String(u))) console.log("LIVE CALL", String(u));
  return real(u, o);
};
