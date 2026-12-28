# BranchKite v1.3.0 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 在设置或「任务 → 版本」选择更新方式。默认面板可见且空闲时每天检查一次正式版，用工具栏提示新版本。
- 支持仅手动检查、只提醒、自动下载和退出后自动安装。可以仅升级一次，也可以在安装前取消。
- 最后一个插件服务正常退出后再切换版本。不会强制重启 Codex，安装失败时尝试恢复原版本并暂停自动安装。

## Changes

- In Settings or Tasks → Versions, choose how to update. By default a visible, idle panel checks for stable releases once a day and shows a toolbar notice.
- Choose manual checks, notifications, automatic downloads or installation on exit. Schedule one update or cancel a pending installation.
- The last plugin service must exit normally before installation. BranchKite never forces a Codex restart. A failed installation pauses automatic installs and attempts to restore the previous version.

## 文件选择 / Downloads

| 文件 / File | 用途 / Use |
| --- | --- |
| `BranchKite-windows.zip` | 解压后运行 `Install.cmd`，含离线演示。 / Extract and run `Install.cmd`. Includes the demo. |
| `BranchKite-demo.html` | 浏览器直接打开，使用内置样例。 / Open in a browser to try the sample project. |
| `SHA256SUMS.txt` | 对照下载文件的 SHA-256 摘要。 / Compare the SHA-256 values with your downloads. |

```powershell
Get-FileHash -Algorithm SHA256 .\BranchKite-windows.zip
```

首次打开面板默认抓取远程。空白项目识别依赖 Windows 商店版 Codex 的界面结构。项目同名、根目录不唯一或控件不可见时，请核对后手动指定路径。

The panel fetches by default when first opened. Automatic detection on a blank project page depends on the Windows Store build of Codex. If project names collide, roots are ambiguous or controls are hidden, verify the directory manually.
