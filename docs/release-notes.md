# BranchKite for Codex v1.4.6 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 修复了退出 Codex 后升级仍停留在“已就绪”的问题。确认单次升级或启用自动安装后，下载和校验完成时会启动临时安装助手。最后一个插件服务退出后，助手会复核版本、安装来源和文件，再执行安装。
- 多个窗口共用一个安装助手。取消升级会停止等待。如果助手无法启动，面板会提示自动安装已暂停，保留已下载的版本供手动安装。
- 切换版本后会核对已启用的插件、安装来源和缓存文件。校验失败时尝试恢复原版本。旧版的单次预约不会在新版本中误显示为待安装。
- 单分支更新只刷新目标分支的跟踪记录，避免自定义抓取规则意外移动其他本地分支。

## 从旧版升级到 1.4.6

修复由 1.4.6 起的插件提供。旧版如果卡在“已就绪”，请等当前任务结束后，在「任务 → 版本 → 本地版本 · 安装与回退」选 v1.4.6，点击「切换到此版本」并确认安装。列表中没有 v1.4.6 时，请退出 Codex，将下方 Windows 安装包解压到固定目录，运行一次 `Install.cmd`。重新打开 Codex，在面板设置中核对 MCP 服务和插件清单均为 1.4.6。

## Changes

- Fixed scheduled updates that stayed at “ready” after Codex closed. When a verified update is scheduled, a temporary helper starts before shutdown. It waits for the last plugin service to exit, rechecks the version, source and files, then installs the update.
- All windows using the same Codex home share a single helper. Canceling the update stops the wait. If the helper cannot start, the panel reports that automatic installation is paused and keeps the download available for manual installation.
- After switching versions, the installer checks the enabled plugin, its source and its cached files. If verification fails, it tries to restore the previous version. An old one-time request no longer appears as pending on a newer version.
- Updating a single branch now limits the fetch to its tracking ref so custom fetch mappings cannot move unrelated local branches.

## Upgrading to 1.4.6

This fix takes effect once 1.4.6 is installed. If an older version stays at “ready”, finish active tasks and select v1.4.6 under **Tasks → Versions**. Choose **Switch to this version** and confirm. If v1.4.6 is missing, exit Codex, extract the Windows ZIP to a permanent folder and run `Install.cmd` once. Reopen Codex and verify that the MCP server and plugin manifest both show 1.4.6 in panel settings.

## 文件选择 / Downloads

| 文件 / File | 用途 / Use |
| --- | --- |
| `BranchKiteForCodex-windows.zip` | 解压后运行 `Install.cmd`，或打开 `BranchKiteForCodex.html` 试用。 / Extract and run `Install.cmd` or open `BranchKiteForCodex.html` for the demo. |
| `BranchKiteForCodex-demo.html` | 浏览器直接打开，使用内置样例。 / Open in a browser to try the sample project. |
| `SHA256SUMS.txt` | 对照下载文件的 SHA-256 摘要。 / Compare the SHA-256 values with your downloads. |

```powershell
Get-FileHash -Algorithm SHA256 .\BranchKiteForCodex-windows.zip
```

首次打开面板默认抓取远程。空白项目识别依赖 Windows 商店版 Codex 的界面结构。项目同名、根目录不唯一或控件不可见时，请核对后手动指定路径。

The panel fetches by default when first opened. Automatic detection on a blank project page depends on the Windows Store build of Codex. If project names collide, roots are ambiguous or controls are hidden, verify the directory manually.
