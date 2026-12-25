# HANDOFF — bohr-compact-x

> 给任何新对话/新代理：开工先读这一页。本仓库是 `dsh-live-compact-x` 的**玻尔·科学空间（SciX / Brain）特化版**。DeepSeek Harness 桌面版请用原仓库，不要用这个包。

## 最后更新

- **2026-12-25（补充分发）新增 `INSTALL.md`（约 1 KB 的给 AI 安装页）**：README 顶部加「分享给别人的最短一句」；别人只需发仓库链接 + 「安装 bohr-compact-x，按 INSTALL.md 来，别读 README，别改我的设置」即可，AI 不必读整份 README。版本仍 1.7.5、代码未改、未发 npm/tag/Release。
- **2026-12-25（本地时间）新建独立仓库 `bohr-compact-x`**：从 `E:\x work\dsh-live-compact-x` 的 1.7.5 本地适配工作树（目标 SciX 0.11.13 的 DSH 0.2.2-rc.1）整理而来；包名、插件 ID、设置桥前缀改为 `bohr-compact-x`；README 补充玻尔空间对话安装提示词与适配说明；HANDOFF/AGENTS 重写。GitHub 仓库目标：<https://github.com/Raysnows/bohr-compact-x>（状态以 GitHub main 为准）。

## 一分钟状态

- 版本：`1.7.5`（与上游 `dsh-live-compact-x` 1.7.5 对齐；本仓库独立、未发 npm）。
- 入口：`shell.bohrium.js`；bundle patch：`cordis.bohrium.patch.yml`（只 insert 一行 `compaction-spine-x`，name 为 `bohr-compact-x`，不动 SciX 核心 `cordis.yml` / 内置预设）。
- 配置：`package.json` 的 `dsh.bundle.patch` 指向 `./cordis.bohrium.patch.yml`，`main` / `exports['.']` 指向 `shell.bohrium.js`。
- 测试：改名后运行 `node test/run-all.mjs`，结果见下方「验证」。
- 安装：SciX 没有图形化插件安装页；对话 AI 通过 `plugin_manager` 的 `validate_bundle` / `install_bundle`（只接受本地目录/ZIP/TGZ/tar.gz）安装。用户提示词在 README「在玻尔空间安装」。
- 已安装的旧适配（参考）：`~/.bohrium/plugins/manifest.json` 中仍是 name `dsh-live-compact-x`、version `1.7.5`、digest `aa7bbb9ad3d0a862f614ba9fa7e0421d3a21bf4a0b52cc398db511fc477bfe3e`、enabled true。新包名为 `bohr-compact-x`，安装新包前应先从对话让 AI 移除旧版；两者不要同时启用。
- 发布：GitHub 新仓库 <https://github.com/Raysnows/bohr-compact-x> 已创建并推送 main（除 `.github/workflows/ci.yml` 外；当前 GitHub token 只有 `repo` scope、没有 `workflow` scope，工作流文件待后续用有权限的凭证补上）。**未执行 npm publish、未打 tag、未建 Release、未更新插件市场**。

## 玻尔空间适配要点（来自本地适配工作树）

- 会话数据只在 SciX 的 `brain.db`（`events` / `sessions`），没有 DSH 的 zstd 会话日志。`spine_search` / `spine_recall` 按 seq 从 `brain.db` 补回助手推理、工具调用参数与检查点原文；`SPINE_SESSIONLESS=1` 让 v2 捕获不依赖会话日志。
- 时间线与统计同源：`src/engine/brain-timeline.js` 用 `node:sqlite` 只读 `projection-cache.db` 的 `projection_rows`（`spine.cuts`、`tokenUsage`、`title`、`workingDirectory` 等）和 `brain.db` 的 `sessions.workspace_path`；`shell.bohrium.js` 把 `brainScopeReader` / `brainTimelineReader` 传给设置桥，本会话 / 工作区 / 全部共用同一份数据。
- `src/recall/brain-source.js`：从 `brain.db` 读取回查正文（`bodyReader`）；`src/engine/host-context.js` 处理 SciX 宿主无完整上下文窗口的问题。
- `src/vendor/compaction-entry.js` + `compaction-bundle.js`：为 SciX 内置 DSH 0.2.2-rc.1 预打包 `@deepseek-ai/dsh-compaction` 等依赖；`package.json` 有 `build:bohrium-vendor` 脚本（esbuild）。
- `cordis.bohrium.patch.yml` 只插入本插件（`name: bohr-compact-x`，`config.takeoverPresets: true`）；SciX 的压缩核心行 `compaction` 保留，`shell.bohrium.js` 在运行时替换 `ctx.compaction`；不覆盖预设。
- 面板：SciX 下用 `settings.section`、`sidebar.right.pane.tab`、`conversation.session.header.utilities` 等；不显示预设接管入口；未加入 `dsh-live-compact-x` 1.7.x 的腾讯云赞助卡。
- 插件数据目录（`$DSH_HOME` 下）：SciX 实际为 `~/.bohrium/plugins/home/`，其中 `spine-settings.json`、`spine-switch.json`、`compaction-spine/` 沿用旧适配文件名；插件目录/清单由 SciX 管理（`~/.bohrium/plugins/manifest.json` + `packages/<digest>/node_modules/<pkg>`）。

## 安装（玻尔空间对话）

1. 用户把仓库链接发给玻尔空间对话 AI 并说「安装 bohr-compact-x，按 INSTALL.md 来，别读 README，别改我的设置」（或粘贴 README 的完整提示词）：AI 下载 `https://codeload.github.com/Raysnows/bohr-compact-x/tar.gz/refs/heads/main`，解压，找到含 `package.json` 的根目录。
2. AI 调 `plugin_manager` 的 `validate_bundle`（本仓库根目录是完整 bundle），通过后 `install_bundle`；启用新包，按提示完整退出并重启 SciX。
3. 若已安装旧版 `dsh-live-compact-x`，先让 AI 卸载（`remove_bundle` 或等价操作）再安装，避免两个压缩服务争用。
4. 重启后变量：在「设置 → 上下文压缩」调整；压缩面板在会话右侧栏「压缩」页签。

## 验证

- 基线（改名前的本地适配工作树）：`node test/run-all.mjs` → `TOTAL_ASSERTIONS=2160 BAD=0`（Node 24.19.0）。
- 改名后：`node test/run-all.mjs` → `TOTAL_ASSERTIONS=2160 BAD=0`（Node 24.19.0）；`docs.test`（CHANGELOG 首条版本/要点数/字数）与 `preset-patch.test`（玻尔补丁只插行、不改预设）均通过。GitHub main 文件将与本地逐个核对 blob。
- **未验证**：未在 SciX 对话里真实走一遍 `validate_bundle` / `install_bundle` 安装 `bohr-compact-x`；需用户或后续会话在玻尔空间按其当前版本实际安装并完整重启确认。

## 下一步

1. （已完成）创建 `Raysnows/bohr-compact-x`（公开）并推送 main；用有 `workflow` scope 的凭证补 `.github/workflows/ci.yml` 后核对远端。
2. 让用户在玻尔空间对话里粘贴 README 的安装提示词，真实安装并重启，检查：插件出现在本地插件列表、`spine_search` / `spine_recall` 可用、面板统计三档一致、与旧 `dsh-live-compact-x` 不冲突。
3. 把这个真机结果补进 HANDOFF；如果安装提示词或包结构需要调整，改 README/HANDOFF 后再推送。

## 约束

- 未经用户明确确认实测通过，不执行 npm publish、打 tag、发 Release、更新插件市场。
- 不修改用户的 `~/.bohrium/plugins/home/spine-settings.json`；会话日志/`brain.db` 只读。
- 保留 MIT 许可与原始版权：`dsh-live-compact`（MerkyorLynn）→ `dsh-live-compact-x`（Raysnows）→ 本仓库 `bohr-compact-x`。
