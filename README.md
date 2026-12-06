# magpie-token-heatmap

一个零依赖的 **[yetone/magpie](https://github.com/yetone/magpie)** 原生插件：把你本地 53 周的 AI Token 用量热力图渲染为 **暗色 + 亮色双 SVG**，并在你日常使用 Magpie 时通过 GitHub Git Data API **自动、无膨胀地同步到独立孤儿分支**，直接展示在你的 GitHub 个人主页 `README.md` 上。

> A zero-dependency native plugin for **[yetone/magpie](https://github.com/yetone/magpie)** that exports your 53-week AI token usage heatmap as crisp dark/light SVGs and auto-syncs them to a single-commit orphan branch for your GitHub Profile README.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/baihao2006/baihao2006/magpie-heatmap/heatmap-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/baihao2006/baihao2006/magpie-heatmap/heatmap-light.svg">
    <img alt="Magpie token usage heatmap live preview" src="https://raw.githubusercontent.com/baihao2006/baihao2006/magpie-heatmap/heatmap-dark.svg" width="98%">
  </picture>
</p>

## 特性 / Features

- **100% 同源数据**：调用 Magpie 官方 `magpie usage --csv all`，完整包含网关请求与已合并的本地 Agent 会话（Claude Code、Codex 等），按 Magpie 内置规则过滤 `rejected` 与 `probe`，分级算法（`sessLevels`）和紫蓝渐变色板（`#a5b4fc` / `#4f46e5`）与客户端一致。
- **双主题 & 双预设**：同时生成 `heatmap-dark.svg` 与 `heatmap-light.svg`，配合 `<picture>` 自动适配 GitHub 明暗模式；内置 **`bento`**（880px 宽、圆角 `12px`、顶部高光与分割线）与 **`magpie`**（复刻客户端原生卡片）两套预设，支持中英文（`zh` / `en`）。
- **默认保护隐私**：主卡仅展示 Token 活跃热力图与轻量摘要（总 Token、活跃天数、单日峰值、更新时间），**默认不公开费用（`$`）、账号邮箱、供应商与模型明细**；可一键关闭所有数字（连同 `<title>` 悬浮提示），也可按需额外导出 `calls` / `cost` SVG。
- **单 Commit 孤儿分支，零历史膨胀**：使用 GitHub Git Data API 原子提交到独立分支（默认 `magpie-heatmap`），分支永远只有 **1 个 commit**，不污染 `main` 记录、不刷假绿点、不与现有 Profile Action（如 `output` 分支）冲突；内置保护分支硬拦截（拒绝孤儿强推 `main` / `master` / `output`）。
- **智能防抖自动更新**：通过 `magpie.hooks`（`onResponse`）在请求结束后防抖 **2 分钟**、最短冷却 **15 分钟**，启动时检查一次，每 **60 分钟** 兜底轮询本地会话；基于数据与样式的 SHA-256 哈希去重（不含更新时间），无变化绝不重复推送；若 CLI 临时失败降级到 `usage.jsonl`，后台自动中止推送，防止残缺数据覆盖完整热力图。
- **完整 Magpie 内置界面**：
  - 侧边栏独立页 **「Token 热力图」**（兼容桌面端与 `magpie web` 远程反代）：暗/亮双图实时预览、一键「立即同步」、可视化配置表单、PAT 安全保存、一键复制 README 引用代码、同步日志。
  - 「用量」页底部迷你状态面板：展示今日用量与快速配置/复制代码。
- **零第三方依赖**：纯标准 ESM，同时兼容 Bun（Magpie 宿主）与 Node.js 18+（独立 CLI）。

## 快速安装 / Quick Start

### 1. 安装到 Magpie

```bash
magpie plugin add github:baihao2006/magpie-token-heatmap
```

配置你的目标仓库（通常是你的 GitHub 个人主页仓库 `<username>/<username>`）：

```bash
magpie plugin options magpie-token-heatmap '{"repo":"<username>/<username>","branch":"magpie-heatmap","preset":"bento","lang":"zh"}'
```

或在 Magpie 左侧栏打开 **「Token 热力图」** 页面进行可视化配置与实时预览。

### 2. 配置 GitHub 鉴权（三选一，按优先级回退）

1. **插件内保存 Fine-grained PAT**：在侧边栏页面粘贴仅授予目标仓库 `Contents: Read and write` 权限的 Token（保存在 `~/.config/magpie/token-heatmap/secret.json`，POSIX 权限 `0600`，前端永不明文回显）。
2. **环境变量**：设置 `GITHUB_TOKEN` 或 `GH_TOKEN`。
3. **本机 GitHub CLI（零配置）**：只要本机已执行过 `gh auth login`，插件会自动复用 `gh auth token`。

### 3. 嵌入 GitHub 个人主页 `README.md`

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/<username>/<username>/magpie-heatmap/heatmap-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/<username>/<username>/magpie-heatmap/heatmap-light.svg">
    <img alt="Magpie token usage heatmap" src="https://raw.githubusercontent.com/<username>/<username>/magpie-heatmap/heatmap-dark.svg" width="98%">
  </picture>
</p>
```

> 提示：GitHub Camo 图片代理对 `raw.githubusercontent.com` 通常存在约 5 分钟缓存，新推送后稍等片刻刷新即可看到更新。

## 独立 CLI 用法 / Standalone CLI

不打开 Magpie 窗口也可以直接通过命令行运行：

```bash
# 本地渲染预览 SVG（不推送）
node ./src/cli.mjs render --preset bento --lang zh --out ./out

# 立即同步到 GitHub（--force 跳过内容哈希去重）
node ./src/cli.mjs sync --repo <username>/<username> --force

# 查看配置、鉴权状态与最近日志
node ./src/cli.mjs status

# 输出可复制的 Markdown 片段
node ./src/cli.mjs snippet

# 保存 / 清除本地 PAT
node ./src/cli.mjs set-token
node ./src/cli.mjs clear-token

# 前台启动本地预览与配置页
node ./src/cli.mjs serve --port 37419
```

## 主要配置项 / Configuration

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 是否开启后台自动同步 |
| `repo` | `""` | 目标 GitHub 仓库（`owner/repo`） |
| `branch` | `"magpie-heatmap"` | 推送目标分支名 |
| `dir` | `""` | 可选子目录前缀 |
| `preset` | `"bento"` | 视觉预设：`bento` 或 `magpie` |
| `lang` | `"zh"` | 卡片语言：`zh` 或 `en` |
| `title` / `subtitle` | `""` | 自定义标题与副标题（留空自动生成） |
| `metrics` | `["tokens"]` | 导出维度数组，可选 `tokens`、`calls`、`cost` |
| `includeCache` | `true` | 是否计入缓存读写 Token（与 Magpie 客户端一致） |
| `showSummary` | `true` | 是否显示摘要数字（关闭后 `<title>` 提示也会隐藏精确数值） |
| `showUpdated` | `true` | 是否在左下角显示更新时间 |
| `showLegend` | `true` | 是否在右下角显示 `少…多` 图例 |
| `weeks` | `53` | 展示周数（4–104） |
| `debounceSeconds` | `120` | 请求结束后防抖等待秒数 |
| `minIntervalMinutes` | `15` | 最短自动推送冷却间隔（分钟） |
| `fallbackIntervalMinutes` | `60` | 兜底定时检查间隔（分钟） |
| `syncOnStart` | `true` | 插件宿主启动 5 秒后自动检查一次 |
| `forceOrphan` | `true` | 单 commit 孤儿分支模式；关闭时使用 `base_tree` 增量保留其他文件 |
| `allowForceProtectedBranch` | `false` | 是否允许对 `main`/`master`/`output` 使用孤儿强推 |
| `allowFallbackPublish` | `false` | CLI 失败降级到 `usage.jsonl` 时是否允许自动推送 |
| `writeBranchReadme` | `true` | 是否在孤儿分支或子目录生成说明 `README.md` |
| `timezone` | `"local"` | `"local"` 或 IANA 时区（如 `"Asia/Shanghai"`） |
| `magpieBin` | `""` | 自定义 `magpie` 可执行文件路径（留空自动探测） |
| `port` | `37419` | 侧边栏本地回环服务端口（仅监听 `127.0.0.1`） |

## 开发与测试 / Development

```bash
npm test
```

## 许可 / License

[MIT](./LICENSE)
