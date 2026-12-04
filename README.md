<div align="center">

# 📊 magpie-quota-4col

**Full-Width 4-Column Quota Dashboard Plugin for [Magpie](https://usemagpie.ai)**

**专做满宽 4 列展示的 Magpie 额度看板页面插件**

[![Magpie](https://img.shields.io/badge/Magpie-%3E%3D0.1.1340-3b82f6?style=flat-square)](https://usemagpie.ai)
[![Dependencies](https://img.shields.io/badge/Dependencies-Zero-10b981?style=flat-square)](#-architecture--security)
[![Layout](https://img.shields.io/badge/Layout-3%20%7C%204%20%7C%205%20Columns-8b5cf6?style=flat-square)](#-features)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square)](LICENSE)

[简体中文](#-为什么做这个插件) · [Quick Start](#-installation) · [Features](#-features) · [Configuration](#%EF%B8%8F-configuration)

</div>

---

## 💡 为什么做这个插件

当 Magpie 里接入的供应商与多账号订阅越来越多（20+ 供应商、40+ 账号），内置「用量 → 概览 → 额度」默认 3 列居中布局在宽屏显示器上两侧留白较多、纵向滚屏成本高。

**`magpie-quota-4col`** 直接在 Magpie 顶部栏新增一个独立的 **「额度 4 列」** 页面 Tab，取消外层居中留白，默认以 **满宽 4 列智能瀑布流** 呈现所有供应商额度、过期预警、余额与趋势折线，一屏扫完核心状态。

---

## ✨ Features

| 功能模块 | 说明 |
| :--- | :--- |
| **📐 满宽 4 列瀑布流（默认）** | 铺满整个 Magpie 窗口宽度，按最短列均衡分布卡片，无大块垂直空洞；支持一键切换 **`3列 / 4列 / 5列`** 与 **`瀑布流 / 网格`** 布局 |
| **🗂️ 多账号聚合与折叠** | 同供应商多账号（如 WorkBuddy、MiniMax、Trae、Antigravity 等）自动合并为单卡，优先展示「全部 N 个账号汇总」，支持单卡展开或全局一键展开/收起 |
| **🎨 原生视觉与主题同步** | 自动跟随 Magpie 深浅色主题与色板变量，采用毛玻璃吸顶工具栏、渐变进度条、低余量/快过期顶部高亮条，并直接加载本地供应商真实图标 |
| **🔎 高频巡检工具栏** | 实时关键词搜索、状态筛选（`全部 / 有余量 / 预警 / 快过期 / 余额 / 异常`）、多维排序（`默认 / 剩余最少 / 最快过期 / 名称`） |
| **📈 轻量内联可视化** | 零外部图表库依赖，直接基于 `quota-history.json` 与 `credits-daily.json` 绘制内联 SVG 额度趋势折线与 21 天每日消耗条；可切 `紧凑` 模式一键隐藏 |
| **🛡️ 隐私打码与偏好持久化** | 支持 `账号已打码` 与 `已用 / 剩余` 切换；所有布局偏好保存在本机 `<magpie-config>/page-quota-4col/prefs.json`，跨重载自动恢复 |

---

## 🚀 Installation

### 方式 1：Magpie CLI 一键安装（推荐）

```bash
magpie plugin add github:Retamonaurora/magpie-quota-4col
```

### 方式 2：在 Magpie 客户端界面安装

1. 打开 Magpie → 顶部栏 **「插件」**
2. 选择添加自定义插件，输入：
   ```text
   github:Retamonaurora/magpie-quota-4col
   ```
3. 安装完成后，顶部栏右侧即会出现 **「额度 4 列」** Tab。

### 方式 3：本地克隆开发

```bash
git clone https://github.com/Retamonaurora/magpie-quota-4col.git
magpie plugin add ./magpie-quota-4col
```

---

## ⚙️ Configuration

插件声明了以下可选配置项（可在 Magpie 插件选项中修改）：

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `port` | `number` | `3475` | 本地看板服务监听端口（仅绑定 `127.0.0.1`） |

### 顶部工具栏快捷键与开关说明

- **列数切换**：`3列` / `4列`（默认） / `5列`（窗口过窄时自动响应式降级为 3 / 2 / 1 列）
- **布局模式**：`瀑布流`（按预估高度均衡分配，无留白） / `网格`（严格按行对齐）
- **展开多账号**：全局切换是否展开多账号明细
- **紧凑**：隐藏趋势折线与每日消耗条，适合超高密度巡检
- **账号已打码**：自动隐藏邮箱、手机号与长 ID 中间字符（默认跟随 Magpie 的隐私脱敏设置）
- **已用 / 剩余**：切换进度条和百分比显示口径
- **自动刷新**：支持 `15秒 / 30秒 / 60秒 / 手动`，页面不可见时自动暂停轮询

---

## 🔒 Architecture & Security

```mermaid
flowchart LR
    M["Magpie Window / magpie web"] -->|"sandbox iframe (page/boot.js)"| S["Local Loopback Server\n127.0.0.1:3475 (Node/Bun)"]
    S -->|"GET /v1/magpie/quotas?kept=1"| G["Magpie Local Gateway\n127.0.0.1:3425"]
    S -->|"Read-only snapshot & history"| F["~/.config/magpie/\nquotas.json · quota-history.json\ncredits-daily.json · icons/"]
```

- **零依赖、零外传**：不依赖任何第三方 npm 运行时包，所有数据仅在本机回环地址流转，不向任何外部服务器发送请求。
- **遵循 Magpie 社区页面插件安全规范**：
  - 仅绑定 `127.0.0.1`，严格校验 `Host` 与 `Origin`（防止 DNS Rebinding 与跨源读取）。
  - 每次启动生成随机内存口令，仅在浏览器导航请求（`Sec-Fetch-Mode: navigate`）时注入页面 `<meta>`，所有 `/api/*` 数据接口均采用常量时间比对校验。
  - 同时兼容 Magpie 桌面客户端与 `magpie web` 远程代理模式（优先走 `window.magpie.service`）。

---

## 🛠️ Standalone Development

```bash
node serve.mjs
# 浏览器打开 http://127.0.0.1:3475/
```

---

## 📄 License

[MIT](LICENSE) © 2026 [Retamonaurora](https://github.com/Retamonaurora)
