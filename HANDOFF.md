# HANDOFF — bohr-compact-x

> 给任何新对话/新代理：开工先读这一页。本仓库是 `dsh-live-compact-x` 的**玻尔·科学空间（SciX / Brain）特化版**。DeepSeek Harness 桌面版请用原仓库，不要用这个包。

## 最后更新

- **2026-12-25（README 截图更新，不升版本）**：把 README 首屏 `assets/screenshots/panel.png` 换成 SciX v1.7.5 浅色面板截图（773×925，含上下文窗口 1.00M「手动」）。只换图，代码、配置、版本号 1.7.5、CHANGELOG 均未改，不新增 tag/Release。
- **2026-12-25（修复：空闲维护把会话 poison、切到 256K 后仍无法发送）**：根因是 SciX brain 要求 `compaction/start` 等会话事件必须在活动 turn（有 run owner）内写入；256K 下 `officialAbove` 缩放为 67.5k，会话约 69.4k 时 idle 维护 `finishTurn` → `handoverPending` → `tryRunHandover` → `runBigCut` 在 turn 已 end 后 append `compaction/start`，被 brain 判 `session event without valid ownership` 并 poison，之后所有 POST /chat 返回 409 `session is poisoned`。同时 `turn-stopping` 里 agent 仍是 running，经 `agent.runMaintenance` 会被拒（already has active work）。**修法**：`shell.bohrium.js` 设 `SPINE_BOHR=1`；`src/engine/index.js` 的 `finishTurn` 支持 `activeTurn`（跳过 maintenanceAbort 预检、180s signal、直接跑 `runCutPass` 不走 `runMaintenance`），无 open turn 时记 `maintenance-skip/no-open-turn`；`runTurnStoppingMaintenance` 传 `activeTurn+signal`；`tryRunHandover` / `runBigCut` / `commitSelectedSpan` 都加无 open turn 保护。测试 `test/unit/adversarial.test.mjs` 新增第 7 节（4 个场景），`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2174 BAD=0**。已装入 digest `dfd1d1d0d223dae207af78ab1fdb3ee2e501674550b8d608cff8221403e1155f` 并重启 SciX；真机在旧会话发送「验证8」收到回复「收到重启3」，`brain.db` seq 10424 `request/context.contextWindow=256000`；turn 结束后决策日志出现 `maintenance-skip / no-open-turn`，`scix.log` 05:57 重启后无新的 poison/chat failed。
- **2026-12-25（切换窗口实测 + 刀线比例修复）**：真机确认不重启切窗口时宿主请求实际使用新窗口：`brain.db` 的 `request/context` 事件 seq 10383 = 256000、seq 10394 = 1000000（对应 `POST /chat` 成功，回复「收到256新版」「收到1M新版」）。发现旧版整套保存把 1M 刀线写死在 `spine-settings.json`，切到 256K 后刀线仍显示 48k/120k/270k/650k（不缩放）；修 `src/config/settings.js::writeOverrides`：切换 `contextWindow` 时，文件里恰好等于旧窗口默认值的刀线键会被删除，交给 `readSettings` 按新窗口重新计算（偏离旧窗口默认值的显式值保留；旧窗口 0 按 1M 基线比对）。真机 256K 显示小刀 12.0k / 中刀 31.0k / 大刀 69.0k / 停切 166k，`spine-decisions.jsonl` 记录 `deepCutAbove:31000`；切回 1M 后显示 48k/120k/270k/650k。测试 2158 断言 BAD=0；已装入新 digest `941375593901ad8ab65cddae9e0497e21705ca78201feda7a2db3735378a4d8e`，测试后窗口还原为 1M。
- **2026-12-25（修复已验证）**：下列修复已装入 SciX 并重启，真机「切窗口后发送」「重启后发送」均通过；`spine-settings.json` 已还原为 1000000。
- **2026-12-25（修复：切换上下文窗口后会话 poison、无法发送）**：SciX brain runtime 的 `appendSessionEvent` 只允许 `request/context` 在会话有活动 run（owner）时写入；插件此前在保存窗口和 `session/created` 时主动 `session.append("request/context")` + `sessions.flush()`，空闲会话会被 runtime 标记 poison（`session event without valid ownership: request/context`，之后所有 POST /chat 返回 409 `session is poisoned`，重启才清）。且如果设置的窗口不是宿主当前值，重启重开会话时 `session/created` 回调会再次写入并再次 poison。**修法**：移除 `appendContextWindowEvent` / `syncSessionContextWindow` 与 `shell.bohrium.js` 里的即时同步、`session/created` 订阅和 `onContextWindowSaved` 回调；只保留 `llm.normalizeModelInfo` 的窗口覆盖，下一次模型请求由宿主 `buildRequest` 自己带 owner 写 `request/context`。README 的窗口配置行同步改为「下一次请求起生效」。
- **2026-12-25（补充分发）新增 `INSTALL.md`（约 1 KB 的给 AI 安装页）**：README 顶部加「分享给别人的最短一句」；别人只需发仓库链接 + 「安装 bohr-compact-x，按 INSTALL.md 来，别读 README，别改我的设置」即可，AI 不必读整份 README。版本仍 1.7.5、代码未改、未发 npm/tag/Release。
- **2026-12-25（本地时间）新建独立仓库 `bohr-compact-x`**：从 `E:\x work\dsh-live-compact-x` 的 1.7.5 本地适配工作树（目标 SciX 0.11.13 的 DSH 0.2.2-rc.1）整理而来；包名、插件 ID、设置桥前缀改为 `bohr-compact-x`；README 补充玻尔空间对话安装提示词与适配说明；HANDOFF/AGENTS 重写。GitHub 仓库目标：<https://github.com/Raysnows/bohr-compact-x>（状态以 GitHub main 为准）。

## 一分钟状态

- 版本：`1.7.5`（与上游 `dsh-live-compact-x` 1.7.5 对齐；本仓库独立、未发 npm）。 README 首屏截图已换成 v1.7.5 浅色 SciX 面板（2026-12-25，不升版本）。
- 入口：`shell.bohrium.js`；bundle patch：`cordis.bohrium.patch.yml`（只 insert 一行 `compaction-spine-x`，name 为 `bohr-compact-x`，不动 SciX 核心 `cordis.yml` / 内置预设）。
- 配置：`package.json` 的 `dsh.bundle.patch` 指向 `./cordis.bohrium.patch.yml`，`main` / `exports['.']` 指向 `shell.bohrium.js`。
- 测试：改名后运行 `node test/run-all.mjs`，结果见下方「验证」。
- 安装：SciX 没有图形化插件安装页；对话 AI 通过 `plugin_manager` 的 `validate_bundle` / `install_bundle`（只接受本地目录/ZIP/TGZ/tar.gz）安装。用户提示词在 README「在玻尔空间安装」。
- 当前已安装（2026-12-25 13:57 起）：`~/.bohrium/plugins/manifest.json` 中为 name `bohr-compact-x`、version `1.7.5`、digest `dfd1d1d0d223dae207af78ab1fdb3ee2e501674550b8d608cff8221403e1155f`、enabled true（含空闲维护 no-open-turn 修复）；旧 digest `941375593901ad8ab65cddae9e0497e21705ca78201feda7a2db3735378a4d8e` 的包目录留在磁盘可回退，旧的 `dsh-live-compact-x` 条目已移除。`scix-ssh` 仍启用。digest 按 SciX brain 的 `bA` 算法重算：按相对 POSIX 路径排序，对每个文件 `sha256.update(JSON.stringify([path, byteLength])).update(" ").update(content)`；之前 manifest 里的 941375… 与实际目录按该算法算出的 6401… 不一致（非内置插件启动时不校验），本次已按真实算法对齐。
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
- 修复后（2026-12-25）：`node test/run-all.mjs` → `TOTAL_ASSERTIONS=2152 BAD=0`；`host-context.test` 新增「不导出即时写 request/context 函数、玻尔入口不订阅 session/created / 不在保存窗口时写事件」。
- **真机验证**（2026-12-25 12:44–12:47 本地时间，SciX 进程 11748 / brain-node 2648，会话 `2025f886-c99a-47a6-8433-fe12cc2dea43`）：打开同一会话发消息收到回复 → 面板切到 256K 并应用（`spine-settings.json` contextWindow=256000）后不重启发消息收到「收到256」→ 切回 1M 并应用（contextWindow=1000000）发消息收到「收到1M」→ 再次重启 SciX、打开同一会话发消息收到「收到重启」。`scix.log` 在 04:23:28 UTC 之后无新的 `session is poisoned`。试后 `contextWindow` 已还原为 1000000（测试前一致）；会话里留下了 4 条验证消息。
- **刀线比例修复真机验证**（2026-12-25 13:10–13:14 本地时间，SciX 进程 4460 / brain-node 1944，新 digest `941375593901ad8ab65cddae9e0497e21705ca78201feda7a2db3735378a4d8e`）：1M 时面板显示 48k/120k/270k/650k；面板点 256K「应用」后显示 29% 与「窗口 256k · 小刀 12.0k · 中刀 31.0k · 大刀 69.0k · 停切 166k」，`spine-settings.json` 只留 `contextWindow:256000` 与非窗口键（等于旧窗口默认值的刀线键被清掉）；不重启发消息收到「收到256新版」，`brain.db` seq 10383 `request/context.contextWindow=256000`，决策日志 `deepCutAbove:31000`；再切回 1M「应用」显示 48k/120k/270k/650k，发消息收到「收到1M新版」，`brain.db` seq 10394 `contextWindow=1000000`；`scix.log` 无新 `session is poisoned`（最后仍是 04:23:28 UTC）。试后 `spine-settings.json` 为 `contextWindow:1000000`。
- **未验证**：没有走 `validate_bundle` / `install_bundle` 的安装路径；本轮是把本地包按 SciX 的 digest 规则放进 `~/.bohrium/plugins/packages/<digest>/node_modules/` 并改 manifest 后重启。

## 下一步

0. （已完成）本次修复与刀线比例修复已在 SciX 真机验证（见上「验证」），并已推送到 GitHub `Raysnows/bohr-compact-x` main（最新提交以 GitHub 为准；未改版本、未打 tag/Release、未发 npm；`.github/workflows/ci.yml` 仍因 token 无 `workflow` scope 暂未上远端）。`README` 的安装提示词与 `validate_bundle` 路径仍未真机走过。
1. （已完成）创建 `Raysnows/bohr-compact-x`（公开）并推送 main；用有 `workflow` scope 的凭证补 `.github/workflows/ci.yml` 后核对远端。
2. 让用户在玻尔空间对话里粘贴 README 的安装提示词，真实安装并重启，检查：插件出现在本地插件列表、`spine_search` / `spine_recall` 可用、面板统计三档一致、与旧 `dsh-live-compact-x` 不冲突。
3. 把这个真机结果补进 HANDOFF；如果安装提示词或包结构需要调整，改 README/HANDOFF 后再推送。

## 约束

- 未经用户明确确认实测通过，不执行 npm publish、打 tag、发 Release、更新插件市场。
- 不修改用户的 `~/.bohrium/plugins/home/spine-settings.json`；会话日志/`brain.db` 只读。
- 保留 MIT 许可与原始版权：`dsh-live-compact`（MerkyorLynn）→ `dsh-live-compact-x`（Raysnows）→ 本仓库 `bohr-compact-x`。
