// Sandboxed launcher page inside Magpie iframe.
// Navigates to window.magpie.service (magpie web) or local loopback 127.0.0.1:<port>.
(async () => {
  const DEFAULT_PORT = 3475;
  const words = {
    en: {
      title: "Quota 4-Col",
      connecting: "Connecting to local 4-column quota service...",
      stopped: (port) => `Local service is not running (127.0.0.1:${port}).`,
      remote: (port) => `Service listens on 127.0.0.1:${port} on the machine running Magpie.`,
      retry: "Retry",
    },
    zh: {
      title: "额度 4 列",
      connecting: "正在连接本地 4 列额度看板服务…",
      stopped: (port) => `本地额度看板服务未运行（127.0.0.1:${port}）。`,
      remote: (port) => `服务仅在运行 Magpie 的本机监听 127.0.0.1:${port}，请在本机打开或走 Magpie Web 代理。`,
      retry: "重试",
    },
  };

  let port = DEFAULT_PORT;
  let theme = "dark";
  let lang = String(navigator.language || "zh").toLowerCase().startsWith("zh") ? "zh" : "en";
  let tokens = null;
  let service = "";

  function applyLang(val) {
    lang = String(val || "").toLowerCase().startsWith("zh") ? "zh" : "en";
    const t = words[lang];
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = t.title;
    document.getElementById("title").textContent = t.title;
    document.getElementById("said").textContent = t.connecting;
    document.getElementById("retry").textContent = t.retry;
  }

  try {
    const cur = await window.magpie?.ready;
    if (cur) {
      if (typeof cur.dark === "boolean") theme = cur.dark ? "dark" : "light";
      if (cur.lang) lang = String(cur.lang).toLowerCase().startsWith("zh") ? "zh" : "en";
      if (cur.tokens && typeof cur.tokens === "object") tokens = cur.tokens;
    }
  } catch {}

  try {
    const opts = await window.magpie?.options?.get?.();
    const n = Number(opts?.port);
    if (Number.isInteger(n) && n > 0 && n < 65536) port = n;
  } catch {}

  try {
    const s = window.magpie?.service;
    if (typeof s === "string" && /^https?:\/\//.test(s)) service = s;
  } catch {}

  applyLang(lang);

  const query = new URLSearchParams();
  query.set("theme", theme);
  query.set("lang", lang);
  query.set("_", String(Date.now()));
  if (tokens) {
    try {
      const slim = {};
      for (const [k, v] of Object.entries(tokens)) {
        const s = String(v ?? "").trim();
        if (s) slim[k] = s;
      }
      if (Object.keys(slim).length) {
        query.set("tokens", btoa(unescape(encodeURIComponent(JSON.stringify(slim)))));
      }
    } catch {}
  }

  const retry = document.getElementById("retry");
  retry.hidden = false;
  retry.addEventListener("click", () => location.reload());

  if (service) {
    const u = new URL(service, location.href);
    for (const [k, v] of query.entries()) u.searchParams.set(k, v);
    location.replace(u.toString());
    return;
  }

  const host = String(location.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  const isLocal = !host || host === "localhost" || host.endsWith(".localhost") || host === "::1" || /^127\./.test(host);
  if (!isLocal) {
    document.getElementById("said").textContent = words[lang].remote(port);
    return;
  }

  setTimeout(() => {
    const el = document.getElementById("said");
    if (el) el.textContent = words[lang].stopped(port);
  }, 5000);

  location.replace(`http://127.0.0.1:${port}/?${query.toString()}`);
})();
