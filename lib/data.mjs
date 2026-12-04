// Loads and enriches Magpie quota data from local gateway + config files.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

function readJsonSafe(file, fallback) {
  try {
    if (!existsSync(file)) return fallback;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function gatewayOrigin() {
  let addr = process.env.MAGPIE_ADDR || process.env.MAGPIE_GATEWAY || "127.0.0.1:3425";
  if (!/^https?:\/\//i.test(addr)) addr = "http://" + addr;
  try {
    return new URL(addr).origin;
  } catch {
    return "http://127.0.0.1:3425";
  }
}

async function fetchGatewayQuotas() {
  const res = await fetch(`${gatewayOrigin()}/v1/magpie/quotas?kept=1`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`gateway HTTP ${res.status}`);
  const body = await res.json();
  return Array.isArray(body?.data) ? body.data : [];
}

function readSnapshotQuotas(dir) {
  const raw = readJsonSafe(join(dir, "quotas.json"), {});
  const list = [];
  for (const rec of Object.values(raw)) {
    const q = rec?.quota;
    if (!q || !q.provider) continue;
    list.push({
      ...q,
      windows: Array.isArray(q.windows)
        ? q.windows.map((w) => ({
            ...w,
            remaining: typeof w.remaining === "number"
              ? w.remaining
              : Math.max(0, 100 - Number(w.used || 0)),
          }))
        : [],
    });
  }
  return list;
}

function buildIconMap(dir) {
  const raw = readJsonSafe(join(dir, "quotas.json"), {});
  const map = new Map();
  for (const rec of Object.values(raw)) {
    const q = rec?.quota;
    if (q?.provider && q?.icon && !map.has(q.provider)) {
      map.set(q.provider, String(q.icon));
    }
  }
  return map;
}

function downsampleSeries(points, maxPoints = 40) {
  if (!Array.isArray(points) || points.length <= maxPoints) return points || [];
  const step = (points.length - 1) / (maxPoints - 1);
  const out = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(points[Math.round(i * step)]);
  }
  return out;
}

function extractHistory(qh, provider, user) {
  if (!qh || typeof qh !== "object") return {};
  const key = `${provider}|${user || ""}`;
  const rec = qh[key];
  if (!rec || typeof rec !== "object") return {};
  const out = {};
  for (const [winName, arr] of Object.entries(rec)) {
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const recent = arr.slice(-80).map((pt) => ({
      at: pt.at || "",
      left: typeof pt.left === "number" ? pt.left : null,
      resetsAt: pt.resetsAt || "",
    })).filter((pt) => pt.left !== null);
    if (recent.length >= 2) {
      out[winName] = downsampleSeries(recent, 36);
    }
  }
  return out;
}

function extractDailyCredits(cd, provider, user) {
  if (!cd || typeof cd !== "object") return null;
  const prefix = `${provider}|${user || ""}|`;
  const entries = Object.entries(cd).filter(([k]) => k.startsWith(prefix));
  if (entries.length === 0) return null;
  // Prefer "总积分" or "Total credits" or the one with most days
  entries.sort((a, b) => {
    const aTotal = /总积分|total/i.test(a[0]) ? 1 : 0;
    const bTotal = /总积分|total/i.test(b[0]) ? 1 : 0;
    if (aTotal !== bTotal) return bTotal - aTotal;
    const aLen = Object.keys(a[1]?.days || {}).length;
    const bLen = Object.keys(b[1]?.days || {}).length;
    return bLen - aLen;
  });
  const [fullKey, rec] = entries[0];
  const label = fullKey.slice(prefix.length);
  const daysObj = rec?.days && typeof rec.days === "object" ? rec.days : {};
  const sortedDates = Object.keys(daysObj).sort().slice(-21);
  if (sortedDates.length === 0) return null;
  const days = sortedDates.map((d) => ({ date: d, value: Number(daysObj[d] || 0) }));
  const total = days.reduce((s, x) => s + x.value, 0);
  return { label, days, total: Math.round(total * 100) / 100 };
}

function aggregateGroupSummary(accounts) {
  if (accounts.length <= 1) return null;
  // Aggregate credit/numeric windows across accounts when window names share limit/unit
  const byName = new Map();
  const order = [];
  for (const acc of accounts) {
    for (const w of acc.windows || []) {
      if (typeof w.limit !== "number" || w.limit <= 0) continue;
      if (!byName.has(w.name)) {
        byName.set(w.name, {
          name: w.name,
          unit: w.unit || "",
          aside: !!w.aside,
          totalLimit: 0,
          totalUsed: 0,
          soonExpAmount: 0,
          soonExpAt: null,
          count: 0,
        });
        order.push(w.name);
      }
      const agg = byName.get(w.name);
      const usedAmt = typeof w.amount === "number"
        ? w.amount
        : (Number(w.used || 0) / 100) * w.limit;
      agg.totalLimit += w.limit;
      agg.totalUsed += usedAmt;
      agg.count += 1;
      if (w.runsOutAt && typeof w.runsOut === "number" && w.runsOut > 0) {
        const expMs = Date.parse(w.runsOutAt);
        const now = Date.now();
        if (Number.isFinite(expMs) && expMs > now && expMs - now <= 14 * 86400 * 1000) {
          agg.soonExpAmount += w.runsOut;
          if (!agg.soonExpAt || expMs < Date.parse(agg.soonExpAt)) {
            agg.soonExpAt = w.runsOutAt;
          }
        }
      }
    }
  }

  const creditWindows = order
    .map((n) => byName.get(n))
    .filter((a) => a.count > 0)
    .map((a) => {
      const remainingAmt = Math.max(0, a.totalLimit - a.totalUsed);
      const pctLeft = a.totalLimit > 0 ? Math.max(0, Math.min(100, (remainingAmt / a.totalLimit) * 100)) : 0;
      return {
        name: a.name,
        unit: a.unit,
        aside: a.aside,
        totalLimit: Math.round(a.totalLimit * 100) / 100,
        totalUsed: Math.round(a.totalUsed * 100) / 100,
        remainingAmt: Math.round(remainingAmt * 100) / 100,
        remaining: Math.round(pctLeft * 10) / 10,
        used: Math.round((100 - pctLeft) * 10) / 10,
        soonExpAmount: Math.round(a.soonExpAmount * 100) / 100,
        soonExpAt: a.soonExpAt,
      };
    });

  // Also average percentage-only windows (like agy-cli / trae / minimax windows without numeric limits)
  if (creditWindows.length === 0) {
    const pctMap = new Map();
    const pctOrder = [];
    for (const acc of accounts) {
      for (const w of acc.windows || []) {
        if (typeof w.remaining !== "number" && typeof w.used !== "number") continue;
        if (!pctMap.has(w.name)) {
          pctMap.set(w.name, { name: w.name, aside: !!w.aside, sumLeft: 0, count: 0 });
          pctOrder.push(w.name);
        }
        const p = pctMap.get(w.name);
        const left = typeof w.remaining === "number" ? w.remaining : Math.max(0, 100 - Number(w.used || 0));
        p.sumLeft += left;
        p.count += 1;
      }
    }
    const avgWindows = pctOrder.map((n) => {
      const p = pctMap.get(n);
      const avgLeft = p.count ? p.sumLeft / p.count : 0;
      return {
        name: p.name,
        aside: p.aside,
        remaining: Math.round(avgLeft * 10) / 10,
        used: Math.round((100 - avgLeft) * 10) / 10,
        avgOf: p.count,
      };
    });
    return avgWindows.length ? { kind: "avg", windows: avgWindows } : null;
  }

  return { kind: "credits", windows: creditWindows };
}

export async function loadQuotaBoardData(dir) {
  const settings = readJsonSafe(join(dir, "settings.json"), {});
  const qh = readJsonSafe(join(dir, "quota-history.json"), {});
  const cd = readJsonSafe(join(dir, "credits-daily.json"), {});
  const iconMap = buildIconMap(dir);

  let records = [];
  let source = "gateway";
  let sourceError = "";
  try {
    records = await fetchGatewayQuotas();
  } catch (err) {
    records = readSnapshotQuotas(dir);
    source = "snapshot";
    sourceError = String(err?.message || err);
  }

  const hiddenList = Array.isArray(settings.usageCardsHidden) ? settings.usageCardsHidden : [];
  const hiddenSet = new Set(hiddenList.map(String));

  // Group by provider preserving order
  const groupsMap = new Map();
  const groupOrder = [];

  for (const rec of records) {
    const provider = String(rec.provider || "unknown");
    const name = String(rec.name || provider);
    const user = String(rec.user || "");
    const rawIcon = rec.icon || iconMap.get(provider) || "";
    const iconFile = typeof rawIcon === "string" && rawIcon.startsWith("file:")
      ? rawIcon.slice(5)
      : "";
    const iconName = typeof rawIcon === "string" && !rawIcon.startsWith("file:")
      ? rawIcon
      : "";

    if (!groupsMap.has(provider)) {
      groupsMap.set(provider, {
        provider,
        name,
        kind: rec.kind || (rec.balance && (!rec.windows || rec.windows.length === 0) ? "balance" : "subscription"),
        iconFile,
        iconName,
        accounts: [],
      });
      groupOrder.push(provider);
    }

    const windows = Array.isArray(rec.windows) ? rec.windows : [];
    const history = extractHistory(qh, provider, user);
    const dailyCredits = extractDailyCredits(cd, provider, user);

    // Check hidden status
    const cardKey = `${provider}|${user}`;
    const isHidden = hiddenSet.has(provider) || hiddenSet.has(cardKey) ||
      hiddenList.some((h) => String(h).startsWith(`${provider}|${user}|`));

    groupsMap.get(provider).accounts.push({
      provider,
      name,
      kind: rec.kind || "subscription",
      plan: rec.plan || "",
      user,
      alias: rec.alias || "",
      balance: rec.balance || "",
      error: rec.error || rec.readError || "",
      readAt: rec.readAt || rec.asOf || "",
      lastServedAt: rec.lastServedAt || "",
      until: rec.until || "",
      readDeferred: !!rec.readDeferred,
      readWhenAsked: !!rec.readWhenAsked,
      hidden: isHidden,
      windows: windows.map((w) => ({
        name: w.name || "",
        used: typeof w.used === "number" ? w.used : 0,
        remaining: typeof w.remaining === "number"
          ? w.remaining
          : Math.max(0, 100 - Number(w.used || 0)),
        resetsAt: w.resetsAt || "",
        display: w.display || "",
        text: w.text || "",
        limit: typeof w.limit === "number" ? w.limit : null,
        amount: typeof w.amount === "number" ? w.amount : null,
        unit: w.unit || "",
        aside: !!w.aside,
        runsOutAt: w.runsOutAt || "",
        runsOut: typeof w.runsOut === "number" ? w.runsOut : null,
        outlasts: typeof w.outlasts === "number" ? w.outlasts : null,
        holds: w.holds || null,
        holdsWhy: w.holdsWhy || "",
        balance: w.balance || "",
        spent: w.spent || "",
        spentSince: w.spentSince || "",
        pool: w.pool || "",
      })),
      history,
      dailyCredits,
    });
  }

  const groups = groupOrder.map((p) => {
    const g = groupsMap.get(p);
    const summary = aggregateGroupSummary(g.accounts);
    // Compute group-level lowest remaining percentage & error state for filtering/sorting
    let minRemaining = null;
    let hasError = false;
    let isBalanceOnly = g.accounts.every((a) => a.balance && a.windows.length === 0 && !a.error);
    let hasExpiringSoon = false;
    const now = Date.now();

    for (const a of g.accounts) {
      if (a.error) hasError = true;
      for (const w of a.windows) {
        if (w.display === "text" || (w.text && w.used === 0 && w.limit === null && !w.resetsAt)) continue;
        if (typeof w.remaining === "number") {
          minRemaining = minRemaining === null ? w.remaining : Math.min(minRemaining, w.remaining);
        }
        if (w.runsOutAt) {
          const ms = Date.parse(w.runsOutAt);
          if (Number.isFinite(ms) && ms > now && ms - now <= 7 * 86400 * 1000) {
            hasExpiringSoon = true;
          }
        }
      }
    }

    return {
      ...g,
      summary,
      minRemaining,
      hasError,
      isBalanceOnly,
      hasExpiringSoon,
      allHidden: g.accounts.every((a) => a.hidden),
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    source,
    sourceError,
    totalProviders: groups.length,
    totalAccounts: records.length,
    defaults: {
      mask: settings.redact !== false,
      showLeft: settings.quotaLeft !== false,
      alertPct: typeof settings.usageAlert === "number" && settings.usageAlert > 0
        ? settings.usageAlert
        : 80,
    },
    groups,
  };
}
