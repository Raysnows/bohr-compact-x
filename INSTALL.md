# 安装 bohr-compact-x（玻尔·科学空间）

玻尔空间没有插件安装按钮，`plugin_manager` 也只接受本地目录/压缩包，不接受 URL。让别人装时，不用复制长提示词：

**把仓库链接发给对方的玻尔空间对话 AI，说一句：**

```
安装 bohr-compact-x，按仓库里的 INSTALL.md 来，别读 README，别改我的设置。
```

仓库链接：<https://github.com/Raysnows/bohr-compact-x>

## 给 AI 的一页说明（不用读 README）

1. 下载并解压 `https://codeload.github.com/Raysnows/bohr-compact-x/tar.gz/refs/heads/main`，找到含 `package.json` 的仓库根目录。
2. 用 `plugin_manager` 的 `validate_bundle` 校验该目录；通过后 `install_bundle` 安装并启用。
3. 如果已经装了旧版 `dsh-live-compact-x`，先移除它（两者会争用压缩服务，不要同时启用）。
4. 安装结果若为 `restart-required`，告诉用户**完整退出并重启 SciX**（刷新页面无效）。
5. 不要修改 `~/.bohrium/plugins/home/spine-settings.json`；不要覆盖用户的已有设置。

安装后位置：「设置 → 上下文压缩」；压缩面板在会话右侧栏「压缩」页签（会话头部也有入口）。

卸载/回滚：对 AI 说「用 plugin_manager 卸载 bohr-compact-x，恢复官方压缩，并告诉我是否需要重启」。
