# AGENTS.md — bohr-compact-x

开工前先读 [HANDOFF.md](HANDOFF.md)。本仓库是 `dsh-live-compact-x` 的**玻尔·科学空间（SciX / Brain）特化版**；DeepSeek Harness 桌面版请用原仓库，不要把本包当作通用 DSH 插件发布。

交付/收尾要求：

1. 每个阶段完成后更新 `HANDOFF.md` 的「最后更新」「一分钟状态」「下一步」。
2. 未经用户明确确认实测通过，不执行 `npm publish`、`git push`、打 tag、发 Release、更新插件市场。
3. 非平凡改动跑 `node test/run-all.mjs`（Node 22/24）；保持 MIT 许可与原始版权（MerkyorLynn、Raysnows）。
4. 玻尔补丁 `cordis.bohrium.patch.yml` 只插入本插件，不覆盖 SciX 内置预设、不含已移除的 workflow 组件；需要改入口/补丁时保留 `package.json` 的 `main: shell.bohrium.js` 与 `dsh.bundle.patch: ./cordis.bohrium.patch.yml`。
5. 不修改用户的 `~/.bohrium/plugins/home/spine-settings.json`；`brain.db`、`projection-cache.db` 与会话日志只读。
6. 安装方式：玻尔空间没有插件安装 UI；用户通过对话让 AI 调 `plugin_manager`（`validate_bundle` → `install_bundle`，只接受本地目录/压缩包）。不要假设 `npm i` 或 `plugin_manager install_bundle(target: 包名)` 可用。
