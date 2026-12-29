# BranchKite for Codex v1.4.7 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 提交、日志、文件比较和工作树列表用文件名颜色显示 Git 状态。未跟踪为红色，已修改为蓝色，新增为绿色。悬停可查看完整路径和状态。浅色和深色主题都保留了选中高亮。
- 发现新版本时，左上角项目名旁会显示版本号。点击可对比当前版本和新版本。选择「下载更新」只下载并校验文件，保留原来的更新设置。需要预约本次升级时，再点「确认退出后安装」。也可以选择明天提醒或取消预约。
- 修复了文件末尾没有换行时差异预览显示错误行号的问题。

## 升级到 1.4.7

使用 1.4.6 时，在「设置 → 插件更新」点击「检查更新」，按提示预约退出后升级。新入口会在 1.4.7 安装后出现。若旧版始终显示“已就绪”，请在「任务 → 版本」手动切换到已下载的 v1.4.7，或等任务结束后退出 Codex，将 Windows 安装包解压到固定目录并运行 Install.cmd。

## Changes

- Filenames now show Git status in the commit, log, comparison and worktree views. Red means untracked, blue means modified and green means added. Hover to see the full path and status. Selected rows stay highlighted in light and dark themes.
- When an update is available, click the version beside the project name to compare versions. **Download update** downloads and verifies the files without changing your update preferences. Choose **Confirm install on exit** to schedule installation. You can also snooze the notice or cancel a pending installation.
- Fixed invalid line numbers beside the missing final newline message in diff previews.

## Upgrading to 1.4.7

In 1.4.6, choose **Settings → Plugin updates → Check for updates** and schedule installation on exit. The new shortcut appears after 1.4.7 is installed. If an older version stays at “ready”, switch to the downloaded v1.4.7 under **Tasks → Versions**. You can also finish active tasks, exit Codex, extract the Windows ZIP to a permanent folder and run Install.cmd.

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
