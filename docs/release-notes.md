# BranchKite v1.1.4 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

BranchKite 原名 GitToolBox。界面为中文，插件标识仍为 `gittoolbox@gittoolbox-local`。保留原有设置和本地快照路径。

- 暂存或提交改名文件时，保留在原路径重新创建的文件。支持取消暂存已加入索引、随后又从工作区删除的文件。
- 面板切换项目时清除旧请求和确认状态。Windows 空白项目页复核当前窗口的选择。切换前已经开始的 Git 命令仍会继续。
- 刷新时检测远程配置与进行中的 Git 操作。拉取恢复点按本地分支命名。
- 版本管理读取本地市场清单，保留原安装目录以便回退。

## Changes

BranchKite was formerly called GitToolBox. The interface remains in Chinese. The plugin ID, local settings and snapshot locations are unchanged.

- Staging or committing a rename preserves a new file at the original path. You can unstage a staged addition even when its working copy is gone.
- Switching projects invalidates old requests and confirmations. The Windows fallback rechecks the selection in the same Codex window. Git commands already in progress can finish.
- Refresh detects remote configuration changes and ongoing Git operations. Pull recovery points use the local branch name.
- Version management reads the local marketplace manifest and remembers the original installation directory for rollback.

## 文件选择 / Downloads

| 文件 / File | 用途 / Use |
| --- | --- |
| `BranchKite-v1.1.4-windows.zip` | 解压后运行 `Install.cmd`，含离线演示。 / Extract and run `Install.cmd`. Includes the demo. |
| `BranchKite-v1.1.4-demo.html` | 浏览器直接打开，使用内置样例。 / Open in a browser to try the sample project. |
| `SHA256SUMS.txt` | 对照下载文件的 SHA-256 摘要。 / Compare the SHA-256 values with your downloads. |

```powershell
Get-FileHash -Algorithm SHA256 .\BranchKite-v1.1.4-windows.zip
```

首次打开面板默认抓取远程。空白项目识别依赖 Windows 商店版 Codex 的界面结构。项目同名、根目录不唯一或控件不可见时，请核对后手动指定路径。

The panel fetches by default when first opened. Automatic detection on a blank project page depends on the Windows Store build of Codex. If project names collide, roots are ambiguous or controls are hidden, verify the directory manually.
