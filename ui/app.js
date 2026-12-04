(() => {
  const KEY = document.querySelector('meta[name="magpie-4col-key"]')?.getAttribute("content") || "";
  const params = new URLSearchParams(location.search);

  // Apply theme & optional Magpie tokens from boot.js query
  const initTheme = params.get("theme");
  if (initTheme === "light" || initTheme === "dark") {
    document.documentElement.setAttribute("data-theme", initTheme);
  } else if (window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    document.documentElement.setAttribute("data-theme", "light");
  }

  const rawTokens = params.get("tokens");
  if (rawTokens) {
    try {
      const tok = JSON.parse(decodeURIComponent(escape(atob(rawTokens))));
      const root = document.documentElement.style;
      if (tok.bg) root.setProperty("--bg", tok.bg);
      if (tok.card) root.setProperty("--card", tok.card);
      if (tok.card2 || tok["card-2"]) root.setProperty("--card-2", tok.card2 || tok["card-2"]);
      if (tok.fg) root.setProperty("--fg", tok.fg);
      if (tok.muted) root.setProperty("--muted", tok.muted);
      if (tok.accent) root.setProperty("--accent", tok.accent);
      if (tok.line) root.setProperty("--line", tok.line);
    } catch {}
  }

  const state = {
    data: null,
    prefs: {
      cols: 4,
      layout: "masonry",
      compact: false,
      mask: true,
      showLeft: true,
      showHidden: false,
      refreshSec: 30,
      expandAll: false,
      expanded: {},
    },
    filter: "all",
    sort: "default",
    query: "",
    timer: null,
  };

  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function apiHeaders(extra = {}) {
    return { "x-magpie-4col-key": KEY, ...extra };
  }

  async function savePrefs(patch) {
    Object.assign(state.prefs, patch);
    try {
      await fetch("api/prefs", {
        method: "POST",
        headers: apiHeaders({ "content-type": "application/json" }),
        body: JSON.stringify(state.prefs),
      });
    } catch {}
  }

  // Account string masking
  function maskAccount(raw) {
    if (!raw) return "";
    if (!state.prefs.mask) return raw;
    const s = String(raw).trim();
    if (!s || s === "signed in" || /^api key/i.test(s)) return s;
    if (s.includes("@")) {
      const [local, domain] = s.split("@");
      const keep = local.length <= 2 ? 1 : 2;
      const dParts = domain.split(".");
      const dHead = dParts[0] ? dParts[0].slice(0, 2) + "***" : "***";
      const dTail = dParts.length > 1 ? "." + dParts.slice(1).join(".") : "";
      return `${local.slice(0, keep)}***@${dHead}${dTail}`;
    }
    if (/^\d{7,}$/.test(s)) {
      return `${s.slice(0, 3)}****${s.slice(-4)}`;
    }
    if (s.length <= 4) return s[0] + "***";
    if (s.length <= 10) return `${s.slice(0, 2)}***${s.slice(-2)}`;
    return `${s.slice(0, 4)}***${s.slice(-4)}`;
  }

  function fmtNum(n) {
    if (typeof n !== "number" || !Number.isFinite(n)) return "";
    if (Math.abs(n - Math.round(n)) < 0.005) return Math.round(n).toLocaleString("en-US");
    return Number(n.toFixed(2)).toLocaleString("en-US", { maximumFractionDigits: 2 });
  }

  function fmtTokens(n) {
    if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return "";
    if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return Math.round(n / 1e3) + "K";
    return String(Math.round(n));
  }

  function fmtPct(p) {
    if (typeof p !== "number" || !Number.isFinite(p)) return "0%";
    const clamped = Math.max(0, Math.min(100, p));
    if (clamped === 0 || clamped === 100 || Math.abs(clamped - Math.round(clamped)) < 0.05) {
      return `${Math.round(clamped)}%`;
    }
    return `${clamped.toFixed(1)}%`;
  }

  function fmtRelFuture(iso) {
    if (!iso) return "";
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    const dt = new Date(ms);
    if (dt.getFullYear() >= 9000) return "长期有效";
    const diff = ms - Date.now();
    const md = `${dt.getMonth() + 1}月${dt.getDate()}日 ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
    if (diff <= 0) return `${md} · 已到期`;
    const mins = Math.round(diff / 60000);
    if (mins < 60) return `${md} · ${mins} 分钟后`;
    const hrs = Math.round(mins / 60);
    if (hrs < 48) return `${md} · ${hrs} 小时后`;
    const days = Math.round(hrs / 24);
    return `${md} · ${days} 天后`;
  }

  function fmtRelPast(iso) {
    if (!iso) return "";
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    const diff = Date.now() - ms;
    if (diff < 60000) return "刚刚更新";
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins} 分钟前`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} 小时前`;
    const days = Math.floor(hrs / 24);
    return `${days} 天前`;
  }

  function fmtShortDate(iso) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    const d = new Date(ms);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function fmtUnit(unit) {
    if (!unit) return "";
    const u = String(unit).toLowerCase();
    if (u === "credits" || u === "credit") return "积分";
    if (u === "tokens") return "tokens";
    if (u === "requests") return "次";
    return unit;
  }

  function translateWinName(name) {
    const map = {
      "5 hours": "5 小时",
      "7 days": "7 天",
      "Credits": "积分",
      "Extra credits": "额外积分",
      "Total credits": "积分合计",
      "Add-on credits": "加量积分",
      "Monthly": "本月",
      "Weekly": "本周",
      "Daily": "今日",
    };
    return map[name] || name;
  }

  // Deterministic brand color for fallback badge icons
  const BRAND_COLORS = {
    codex: "#10a37f",
    deepseek: "#4d6bfe",
    zhipu: "#3b5bfd",
    workbuddy: "#10b981",
    "workbuddy-ai": "#059669",
    qoder: "#2563eb",
    "qoder-cn": "#2563eb",
    qwenwork: "#6366f1",
    zcode: "#475569",
    trae: "#0ea5e9",
    "trae-cn": "#0ea5e9",
    "trae-global": "#0284c7",
    "minimax-code": "#ec4899",
    "minimax-code-global": "#db2777",
    "agy-cli": "#8b5cf6",
    openrouter: "#6366f1",
  };

  function providerColor(provider) {
    if (BRAND_COLORS[provider]) return BRAND_COLORS[provider];
    let h = 0;
    for (let i = 0; i < provider.length; i++) h = (h * 31 + provider.charCodeAt(i)) >>> 0;
    const palette = ["#3b82f6", "#0ea5e9", "#10b981", "#8b5cf6", "#ec4899", "#f59e0b", "#14b8a6", "#6366f1"];
    return palette[h % palette.length];
  }

  function renderIcon(group) {
    if (group.iconFile) {
      return `<img class="p-ico" src="api/icon/${encodeURIComponent(group.iconFile)}" alt="" loading="lazy">`;
    }
    const letter = (group.name || group.provider || "?").trim().slice(0, 1).toUpperCase();
    return `<span class="p-badge-ico" style="background:${providerColor(group.provider)}">${esc(letter)}</span>`;
  }

  function pctSeverity(remaining) {
    const alertLeft = 100 - (state.data?.defaults?.alertPct || 80);
    if (remaining <= Math.min(10, alertLeft / 2)) return "bad";
    if (remaining <= Math.max(20, alertLeft)) return "warn";
    return "ok";
  }

  function renderWindow(w, fullSpan = false) {
    // Text-only informational window
    if (w.display === "text" || (w.text && w.limit === null && !w.resetsAt && w.used === 0 && w.remaining === 100)) {
      return `<div class="win full-span">
        <div class="win-hd"><span class="win-name">${esc(translateWinName(w.name))}</span></div>
        <div class="win-text-note">${esc(w.text || w.display)}</div>
      </div>`;
    }

    const showLeft = state.prefs.showLeft;
    const rem = Math.max(0, Math.min(100, Number(w.remaining ?? (100 - (w.used || 0)))));
    const used = Math.max(0, Math.min(100, 100 - rem));
    const displayPct = showLeft ? rem : used;
    const sev = pctSeverity(rem);
    const barWidth = Math.max(0, Math.min(100, displayPct));

    let qtyStr = "";
    if (typeof w.limit === "number" && w.limit > 0) {
      const usedAmt = typeof w.amount === "number" ? w.amount : (used / 100) * w.limit;
      const leftAmt = Math.max(0, w.limit - usedAmt);
      const val = showLeft ? leftAmt : usedAmt;
      const unitTxt = fmtUnit(w.unit);
      qtyStr = `${fmtNum(val)} / ${fmtNum(w.limit)}${unitTxt ? " " + unitTxt : ""} · `;
    } else if (w.balance) {
      qtyStr = `${w.balance} · `;
    }

    const labelStr = `${qtyStr}${showLeft ? "剩余" : "已用"} ${fmtPct(displayPct)}`;

    const subs = [];
    if (w.resetsAt) {
      const rel = fmtRelFuture(w.resetsAt);
      if (rel) subs.push(`<div>重置于 ${esc(rel)}</div>`);
    }
    if (w.runsOutAt && typeof w.runsOut === "number" && w.runsOut > 0) {
      const rel = fmtRelFuture(w.runsOutAt);
      const unitTxt = fmtUnit(w.unit || "credits");
      subs.push(`<div class="win-exp">${esc(fmtNum(w.runsOut))} ${esc(unitTxt)} 将于 ${esc(rel)} 过期</div>`);
    }
    if (w.holds && typeof w.holds === "object" && (w.holds.tokens || w.holds.cost)) {
      const parts = [];
      if (w.holds.tokens) {
        const totalTok = w.holds.tokens + (w.holds.routed?.cacheRead || 0);
        parts.push(`预估 ≈ ${fmtTokens(totalTok)} tokens`);
      }
      if (w.holds.cost && w.holds.cost >= 0.01) {
        parts.push(`≈ $${w.holds.cost.toFixed(2)}`);
      }
      if (parts.length) subs.push(`<div>${esc(parts.join(" · "))}</div>`);
    }
    if (w.spent) {
      subs.push(`<div>已消耗 ${esc(w.spent)}${w.spentSince ? " (" + esc(w.spentSince) + ")" : ""}</div>`);
    }

    return `<div class="win${fullSpan ? " full-span" : ""}">
      <div class="win-hd">
        <span class="win-name" title="${esc(w.name)}">${esc(translateWinName(w.name))}</span>
        <span class="win-pct ${sev}">${esc(labelStr)}</span>
      </div>
      <div class="bar-track">
        <div class="bar-fill ${sev}" style="width:${barWidth.toFixed(1)}%"></div>
      </div>
      ${subs.length ? `<div class="win-sub">${subs.join("")}</div>` : ""}
    </div>`;
  }

  function renderSparkline(history) {
    if (!history || typeof history !== "object") return "";
    const entries = Object.entries(history).filter(([, pts]) => Array.isArray(pts) && pts.length >= 2);
    if (entries.length === 0) return "";

    const seriesColors = ["#3b82f6", "#f59e0b", "#22c55e", "#a855f7"];
    const shown = entries.slice(0, 3);
    const W = 260, H = 46, padX = 2, padY = 4;

    let minT = Infinity, maxT = -Infinity;
    for (const [, pts] of shown) {
      for (const p of pts) {
        const t = Date.parse(p.at);
        if (Number.isFinite(t)) {
          if (t < minT) minT = t;
          if (t > maxT) maxT = t;
        }
      }
    }
    if (!Number.isFinite(minT) || maxT <= minT) {
      minT = 0;
      maxT = 1;
    }

    const paths = [];
    const legends = [];
    shown.forEach(([name, pts], idx) => {
      const color = seriesColors[idx % seriesColors.length];
      const coords = pts.map((p, i) => {
        const t = Date.parse(p.at);
        const rx = Number.isFinite(t) && maxT > minT ? (t - minT) / (maxT - minT) : i / Math.max(1, pts.length - 1);
        const left = Math.max(0, Math.min(100, Number(p.left ?? 0)));
        const val = state.prefs.showLeft ? left : 100 - left;
        const x = padX + rx * (W - padX * 2);
        const y = padY + (1 - val / 100) * (H - padY * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      paths.push(`<polyline fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" points="${coords.join(" ")}"/>`);
      const last = pts[pts.length - 1];
      const lastVal = state.prefs.showLeft ? last.left : 100 - last.left;
      legends.push(`<span><i class="spark-dot" style="background:${color}"></i>${esc(translateWinName(name))} ${esc(fmtPct(lastVal))}</span>`);
    });

    const startLbl = minT > 1 ? fmtShortDate(new Date(minT).toISOString()) : "";
    const endLbl = maxT > 1 ? fmtShortDate(new Date(maxT).toISOString()) : "";

    return `<div class="spark-wrap">
      <div class="spark-hd">
        <span>${state.prefs.showLeft ? "剩余额度走势" : "已用额度走势"}</span>
        <span>${esc(startLbl)}${startLbl && endLbl && startLbl !== endLbl ? " → " + esc(endLbl) : ""}</span>
      </div>
      <svg class="spark-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <line x1="0" y1="${padY}" x2="${W}" y2="${padY}" stroke="currentColor" stroke-opacity="0.08" stroke-dasharray="2 3"/>
        <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="currentColor" stroke-opacity="0.08" stroke-dasharray="2 3"/>
        <line x1="0" y1="${H - padY}" x2="${W}" y2="${H - padY}" stroke="currentColor" stroke-opacity="0.1"/>
        ${paths.join("")}
      </svg>
      <div class="spark-legend">${legends.join("")}</div>
    </div>`;
  }

  function renderDailyStrip(daily) {
    if (!daily || !Array.isArray(daily.days) || daily.days.length === 0) return "";
    const maxVal = Math.max(1, ...daily.days.map((d) => d.value));
    const padCount = Math.max(0, 21 - daily.days.length);
    const cells = [];
    for (let i = 0; i < padCount; i++) {
      cells.push(`<div class="daily-cell"></div>`);
    }
    for (const d of daily.days) {
      const ratio = d.value > 0 ? Math.max(0.22, d.value / maxVal) : 0;
      const bg = ratio > 0 ? `rgba(59, 130, 246, ${ratio.toFixed(2)})` : "";
      cells.push(`<div class="daily-cell" style="${bg ? "background:" + bg : ""}" title="${esc(d.date)}: ${esc(fmtNum(d.value))}"></div>`);
    }
    return `<div class="daily-wrap">
      <div class="daily-hd">
        <span>每日消耗 · ${esc(daily.label)}</span>
        <span>${daily.days.length} 天共 ${esc(fmtNum(daily.total))}</span>
      </div>
      <div class="daily-cells">${cells.join("")}</div>
    </div>`;
  }

  function renderSummary(group) {
    const s = group.summary;
    if (!s || !Array.isArray(s.windows) || s.windows.length === 0) return "";

    const asideCount = s.windows.filter((w) => w.aside).length;
    const useTwo = asideCount >= 2;
    const showLeft = state.prefs.showLeft;

    const items = s.windows.map((w) => {
      const valPct = showLeft ? w.remaining : w.used;
      const sev = pctSeverity(w.remaining);
      const isFull = useTwo && !w.aside;
      let label = `${showLeft ? "剩余" : "已用"} ${fmtPct(valPct)}`;
      if (s.kind === "credits") {
        const amt = showLeft ? w.remainingAmt : w.totalUsed;
        const unitTxt = fmtUnit(w.unit);
        label = `${fmtNum(amt)} / ${fmtNum(w.totalLimit)}${unitTxt ? " " + unitTxt : ""} · ${showLeft ? "剩余" : "已用"} ${fmtPct(valPct)}`;
      }
      const exp = w.soonExpAmount > 0 && w.soonExpAt
        ? `<div class="win-sub"><div class="win-exp">${esc(fmtNum(w.soonExpAmount))} ${esc(fmtUnit(w.unit || "credits"))} 将于 ${esc(fmtRelFuture(w.soonExpAt))} 过期</div></div>`
        : "";
      return `<div class="win${isFull ? " full-span" : ""}">
        <div class="win-hd">
          <span class="win-name">${esc(translateWinName(w.name))}</span>
          <span class="win-pct ${sev}">${esc(label)}</span>
        </div>
        <div class="bar-track"><div class="bar-fill ${sev}" style="width:${Math.max(0, Math.min(100, valPct)).toFixed(1)}%"></div></div>
        ${exp}
      </div>`;
    });

    return `<div class="summary-box">
      <div class="summary-hd">
        <span>全部 ${group.accounts.length} 个账号汇总</span>
        <span>${s.kind === "avg" ? "均值" : "合计"}</span>
      </div>
      <div class="win-grid${useTwo ? " two-col" : ""}">${items.join("")}</div>
    </div>`;
  }

  function renderAccount(acc, isSingleAccount) {
    const parts = [];

    if (!isSingleAccount || acc.user || acc.plan) {
      const displayUser = acc.alias || maskAccount(acc.user);
      const metaRight = [];
      if (acc.plan && !isSingleAccount) metaRight.push(acc.plan);
      if (acc.until && !acc.until.startsWith("9999")) metaRight.push(`有效期至 ${fmtShortDate(acc.until)}`);
      if (displayUser || metaRight.length) {
        parts.push(`<div class="acc-hd">
          <span class="acc-user" title="${esc(displayUser)}">${esc(displayUser || "默认账号")}</span>
          ${metaRight.length ? `<span class="acc-plan">${esc(metaRight.join(" · "))}</span>` : ""}
        </div>`);
      }
    }

    // Balance-only account
    if (acc.balance && acc.windows.length === 0) {
      parts.push(`<div class="balance-row">
        <span class="balance-label">余额</span>
        <span class="balance-val">${esc(acc.balance)}</span>
      </div>`);
    } else if (acc.balance && acc.windows.length > 0) {
      parts.push(`<div class="sub-meta"><span>当前余额：<strong>${esc(acc.balance)}</strong></span></div>`);
    }

    if (acc.windows.length > 0) {
      // Decide 2-column subgrid if multiple windows are marked aside or if there are exactly 2 short-label windows (e.g. 5h + 7d)
      const asideCount = acc.windows.filter((w) => w.aside).length;
      const twoShort = acc.windows.length === 2 && acc.windows.every((w) => w.name.length <= 16 && w.limit === null && !w.text);
      const useTwo = asideCount >= 2 || twoShort;
      const winHtml = acc.windows.map((w) => {
        const fullSpan = useTwo && asideCount >= 2 && !w.aside;
        return renderWindow(w, fullSpan);
      }).join("");
      parts.push(`<div class="win-grid${useTwo ? " two-col" : ""}">${winHtml}</div>`);
    }

    if (acc.error) {
      parts.push(`<div class="err-box">${esc(acc.error)}</div>`);
    }

    const sparkHtml = renderSparkline(acc.history);
    if (sparkHtml) parts.push(sparkHtml);

    const dailyHtml = renderDailyStrip(acc.dailyCredits);
    if (dailyHtml) parts.push(dailyHtml);

    const footParts = [];
    if (acc.readAt) footParts.push(fmtRelPast(acc.readAt));
    if (acc.lastServedAt) footParts.push(`最近使用 ${fmtRelPast(acc.lastServedAt)}`);
    if (acc.readDeferred) footParts.push("按需读取");
    if (footParts.length) {
      parts.push(`<div class="sub-meta"><span>${esc(footParts.join(" · "))}</span></div>`);
    }

    return `<div class="acc-block">${parts.join("")}</div>`;
  }

  function isGroupExpanded(group) {
    if (group.accounts.length <= 1) return true;
    const explicit = state.prefs.expanded?.[group.provider];
    if (typeof explicit === "boolean") return explicit;
    return !!state.prefs.expandAll;
  }

  // Deterministic height estimate for balanced 4-column masonry distribution
  function estimateCardHeight(group) {
    if (group.isBalanceOnly) return 96;
    const expanded = isGroupExpanded(group);
    let h = 52;
    if (group.summary) h += 55 + group.summary.windows.length * 36;
    const shownAccounts = expanded ? group.accounts : (group.summary ? [] : group.accounts.slice(0, 1));
    for (const acc of shownAccounts) {
      h += 30;
      const winRows = acc.windows.length <= 2 ? 1 : Math.ceil(acc.windows.length * 0.7);
      h += winRows * 52;
      if (acc.error) h += 56;
      if (!state.prefs.compact) {
        if (acc.history && Object.keys(acc.history).length) h += 84;
        if (acc.dailyCredits) h += 42;
      }
    }
    return h;
  }

  function renderProviderCard(group) {
    const multi = group.accounts.length > 1;
    const expanded = isGroupExpanded(group);
    const singleAcc = group.accounts[0];
    const headerTags = [];

    if (multi) {
      headerTags.push(`<span class="tag">${group.accounts.length} 账号</span>`);
    } else if (singleAcc?.plan) {
      headerTags.push(`<span class="tag plan" title="${esc(singleAcc.plan)}">${esc(singleAcc.plan)}</span>`);
    }
    if (group.hasExpiringSoon) {
      headerTags.push(`<span class="tag warn">快过期</span>`);
    }

    const toggleBtn = multi
      ? `<button type="button" class="expand-btn" data-toggle="${esc(group.provider)}">${expanded ? "收起明细" : "展开账号"}</button>`
      : "";

    let body = "";
    if (multi && group.summary) {
      body += renderSummary(group);
    }

    if (!multi) {
      body += `<div class="acc-list">${renderAccount(singleAcc, true)}</div>`;
    } else if (expanded) {
      body += `<div class="acc-list multi">${group.accounts.map((a) => renderAccount(a, false)).join("")}</div>`;
    } else if (!group.summary) {
      body += `<div class="acc-list">${renderAccount(group.accounts[0], false)}</div>`;
    }

    const classes = ["pcard"];
    if (group.hasError && group.accounts.every((a) => a.windows.length === 0)) {
      classes.push("is-error");
    } else if (group.minRemaining !== null && group.minRemaining <= 10) {
      classes.push("is-low");
    } else if (group.hasExpiringSoon || (group.minRemaining !== null && group.minRemaining <= 20)) {
      classes.push("is-warn");
    }
    if (group.allHidden) classes.push("is-hidden");

    return `<article class="${classes.join(" ")}" data-provider="${esc(group.provider)}">
      <div class="pcard-hd">
        <div class="pcard-brand">
          ${renderIcon(group)}
          <span class="pcard-name" title="${esc(group.name)}">${esc(group.name)}</span>
        </div>
        <div class="pcard-hd-right">
          ${headerTags.join("")}
          ${toggleBtn}
        </div>
      </div>
      ${body}
    </article>`;
  }

  function getFilteredGroups() {
    if (!state.data) return [];
    const alertLeft = 100 - (state.data.defaults?.alertPct || 80);
    const q = state.query.trim().toLowerCase();

    let list = state.data.groups.filter((g) => {
      if (!state.prefs.showHidden && g.allHidden) return false;
      if (state.filter === "ok") {
        if (g.hasError && g.minRemaining === null) return false;
        if (g.minRemaining !== null && g.minRemaining <= alertLeft) return false;
      } else if (state.filter === "warn") {
        if (g.minRemaining === null || g.minRemaining > alertLeft) return false;
      } else if (state.filter === "expiring") {
        if (!g.hasExpiringSoon) return false;
      } else if (state.filter === "balance") {
        if (!g.isBalanceOnly && !g.accounts.some((a) => a.balance)) return false;
      } else if (state.filter === "error") {
        if (!g.hasError) return false;
      }

      if (q) {
        const hay = [
          g.name,
          g.provider,
          ...g.accounts.map((a) => `${a.plan} ${a.alias} ${state.prefs.mask ? "" : a.user} ${a.windows.map((w) => w.name).join(" ")}`),
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.sort === "low") {
      list = [...list].sort((a, b) => {
        const av = a.minRemaining === null ? 999 : a.minRemaining;
        const bv = b.minRemaining === null ? 999 : b.minRemaining;
        return av - bv;
      });
    } else if (state.sort === "expiring") {
      const soonest = (g) => {
        let min = Infinity;
        for (const a of g.accounts) {
          for (const w of a.windows) {
            if (w.runsOutAt) {
              const t = Date.parse(w.runsOutAt);
              if (Number.isFinite(t) && t < min) min = t;
            }
          }
        }
        return min;
      };
      list = [...list].sort((a, b) => soonest(a) - soonest(b));
    } else if (state.sort === "name") {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    }

    return list;
  }

  function effectiveCols() {
    const w = window.innerWidth;
    const want = state.prefs.cols || 4;
    if (w <= 540) return 1;
    if (w <= 820) return Math.min(want, 2);
    if (w <= 1120) return Math.min(want, 3);
    return want;
  }

  function renderBoard() {
    const board = $("board");
    document.body.classList.toggle("is-compact", !!state.prefs.compact);
    board.style.setProperty("--cols", String(state.prefs.cols || 4));
    board.className = `board ${state.prefs.layout === "grid" ? "grid" : "masonry"}`;

    const groups = getFilteredGroups();
    if (!state.data) {
      board.innerHTML = `<div class="empty-state">正在读取本地 Magpie 额度数据…</div>`;
      return;
    }

    const totalAccounts = groups.reduce((s, g) => s + g.accounts.length, 0);
    $("countPill").textContent = `${groups.length} 供应商 · ${totalAccounts} 账号`;

    const srcPill = $("sourcePill");
    if (state.data.source !== "gateway") {
      srcPill.hidden = false;
      srcPill.textContent = "快照模式（网关未响应）";
    } else {
      srcPill.hidden = true;
    }

    if (groups.length === 0) {
      board.innerHTML = `<div class="empty-state">当前筛选条件下没有匹配的额度卡片</div>`;
      return;
    }

    if (state.prefs.layout === "grid") {
      board.innerHTML = groups.map(renderProviderCard).join("");
    } else {
      const colCount = effectiveCols();
      const buckets = Array.from({ length: colCount }, () => ({ h: 0, html: [] }));
      for (const g of groups) {
        // Place card into shortest column for balanced masonry
        let best = 0;
        for (let i = 1; i < colCount; i++) {
          if (buckets[i].h < buckets[best].h) best = i;
        }
        buckets[best].html.push(renderProviderCard(g));
        buckets[best].h += estimateCardHeight(g);
      }
      board.innerHTML = buckets
        .map((b) => `<div class="masonry-col">${b.html.join("")}</div>`)
        .join("");
    }

    $("updatedText").textContent = `上次更新：${new Date(state.data.generatedAt).toLocaleTimeString("zh-CN", { hour12: false })}`;
  }

  function syncToolbarUI() {
    document.querySelectorAll("#colSeg button").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.cols) === state.prefs.cols);
    });
    document.querySelectorAll("#layoutSeg button").forEach((b) => {
      b.classList.toggle("active", b.dataset.layout === state.prefs.layout);
    });
    document.querySelectorAll("#modeSeg button").forEach((b) => {
      b.classList.toggle("active", (b.dataset.left === "1") === !!state.prefs.showLeft);
    });
    $("compactBtn").classList.toggle("active", !!state.prefs.compact);
    $("maskBtn").classList.toggle("active", !!state.prefs.mask);
    $("maskBtn").textContent = state.prefs.mask ? "账号已打码" : "显示账号";
    $("expandAllBtn").classList.toggle("active", !!state.prefs.expandAll);
    $("expandAllBtn").textContent = state.prefs.expandAll ? "收起多账号" : "展开多账号";
    $("refreshSelect").value = String(state.prefs.refreshSec ?? 30);
    $("toggleHiddenBtn").textContent = state.prefs.showHidden ? "隐藏已屏蔽卡片" : "显示已屏蔽卡片";
  }

  function scheduleRefresh() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    const sec = Number(state.prefs.refreshSec || 0);
    if (sec > 0) {
      state.timer = setInterval(() => {
        if (!document.hidden) fetchQuotas(false);
      }, sec * 1000);
    }
  }

  let initializedPrefs = false;

  async function fetchQuotas(force = false) {
    const btn = $("refreshBtn");
    btn.classList.add("spinning");
    try {
      const res = await fetch(force ? "api/quotas?force=1" : "api/quotas", {
        method: force ? "POST" : "GET",
        headers: apiHeaders(),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      state.data = payload;
      if (!initializedPrefs) {
        initializedPrefs = true;
        if (payload.prefs) {
          state.prefs = { ...state.prefs, ...payload.prefs };
        } else if (payload.defaults) {
          state.prefs.mask = payload.defaults.mask;
          state.prefs.showLeft = payload.defaults.showLeft;
        }
        syncToolbarUI();
        scheduleRefresh();
      }
      renderBoard();
    } catch (err) {
      $("board").innerHTML = `<div class="empty-state">加载额度数据失败：${esc(err?.message || err)}</div>`;
    } finally {
      btn.classList.remove("spinning");
    }
  }

  // Event wiring
  $("searchInput").addEventListener("input", (e) => {
    state.query = e.target.value;
    renderBoard();
  });

  $("filterSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-filter]");
    if (!btn) return;
    state.filter = btn.dataset.filter;
    document.querySelectorAll("#filterSeg button").forEach((b) => b.classList.toggle("active", b === btn));
    renderBoard();
  });

  $("sortSelect").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderBoard();
  });

  $("colSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-cols]");
    if (!btn) return;
    savePrefs({ cols: Number(btn.dataset.cols) });
    syncToolbarUI();
    renderBoard();
  });

  $("layoutSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-layout]");
    if (!btn) return;
    savePrefs({ layout: btn.dataset.layout });
    syncToolbarUI();
    renderBoard();
  });

  $("modeSeg").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-left]");
    if (!btn) return;
    savePrefs({ showLeft: btn.dataset.left === "1" });
    syncToolbarUI();
    renderBoard();
  });

  $("compactBtn").addEventListener("click", () => {
    savePrefs({ compact: !state.prefs.compact });
    syncToolbarUI();
    renderBoard();
  });

  $("maskBtn").addEventListener("click", () => {
    savePrefs({ mask: !state.prefs.mask });
    syncToolbarUI();
    renderBoard();
  });

  $("expandAllBtn").addEventListener("click", () => {
    const next = !state.prefs.expandAll;
    savePrefs({ expandAll: next, expanded: {} });
    syncToolbarUI();
    renderBoard();
  });

  $("refreshSelect").addEventListener("change", (e) => {
    savePrefs({ refreshSec: Number(e.target.value) });
    scheduleRefresh();
  });

  $("refreshBtn").addEventListener("click", () => fetchQuotas(true));

  $("toggleHiddenBtn").addEventListener("click", () => {
    savePrefs({ showHidden: !state.prefs.showHidden });
    syncToolbarUI();
    renderBoard();
  });

  $("board").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-toggle]");
    if (!btn) return;
    const provider = btn.dataset.toggle;
    const group = state.data?.groups.find((g) => g.provider === provider);
    if (!group) return;
    const nextVal = !isGroupExpanded(group);
    const expanded = { ...(state.prefs.expanded || {}), [provider]: nextVal };
    savePrefs({ expanded });
    renderBoard();
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (state.prefs.layout !== "masonry") return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderBoard, 120);
  });

  fetchQuotas(false);
})();
