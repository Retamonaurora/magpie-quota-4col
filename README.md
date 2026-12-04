# magpie-quota-4col

A full-width **4-column quota dashboard** page plugin for [Magpie](https://usemagpie.ai).

专做 **4 列满宽展示** 的 Magpie 额度看板页面插件，直接在 Magpie 顶部栏新增「额度 4 列」页面 Tab，解决供应商与账号较多时默认 3 列留白过多、滚屏过长的问题。

## Features

- **Full-width 4-column layout (default)** — balanced shortest-column masonry (`瀑布流`) with instant switching to `3 / 4 / 5` columns and strict row-aligned `网格` mode.
- **Provider grouping & multi-account aggregation** — merges multiple accounts under the same provider into one card with an aggregated summary bar (`全部 N 个账号汇总`) and one-click expand/collapse.
- **Native Magpie look & theme sync** — automatically follows Magpie's dark/light theme and palette tokens; displays real provider icons from Magpie's icon cache.
- **Rich inspection toolbar** — live search, status filters (`全部 / 有余量 / 预警 / 快过期 / 余额 / 异常`), sorting (`默认 / 剩余最少 / 最快过期 / 名称`), compact mode, account masking (`账号已打码`), remaining/used toggle (`已用 / 剩余`), and auto-refresh.
- **Sparklines & daily credits strips** — lightweight zero-dependency inline SVG trend curves (`quota-history.json`) and 21-day credit usage strips (`credits-daily.json`).
- **Zero dependencies & local-only** — runs a hardened loopback HTTP server (`127.0.0.1:3475`, configurable via plugin `port` option), compatible with both Magpie desktop and `magpie web`.

## Installation

Install directly from GitHub via Magpie CLI:

```bash
magpie plugin add github:Retamonaurora/magpie-quota-4col
```

Or from a local clone:

```bash
git clone https://github.com/Retamonaurora/magpie-quota-4col.git
magpie plugin add ./magpie-quota-4col
```

## Configuration

| Option | Default | Description |
| :--- | :--- | :--- |
| `port` | `3475` | Local loopback port for the dashboard service (`127.0.0.1`). |

User layout preferences (column count, masonry/grid mode, compact mode, account masking, expanded providers, auto-refresh interval) are automatically saved to `<magpie-config-dir>/page-quota-4col/prefs.json`.

## Standalone Development

```bash
node serve.mjs
# Open http://127.0.0.1:3475/
```

## License

MIT
