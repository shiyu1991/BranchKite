# BranchKite v1.4.0 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 插件更名为 BranchKite for Codex。首次从 1.3.0 或更早版本升级，请在任务结束后退出 Codex，解压并运行新版 Install.cmd，完成新标识迁移。
- 直接拉取只快进当前分支的上游。保留预览，历史分叉时可选合并或变基。
- Git 自动整合无冲突的改动。可选的 Codex 智能合并会生成冲突草稿，失败时保留手动处理。设置窗口内部滚动。

## Changes

- The plugin is now BranchKite for Codex. When upgrading from 1.3.0 or earlier, exit Codex after active tasks finish and run the new Install.cmd to migrate the plugin ID.
- Quick pull fast-forwards from the current upstream. Preview a pull to choose merge or rebase if histories diverge.
- Git handles clean merges. Optional Codex suggestions draft conflict resolutions with manual fallback. Settings scroll within a bounded window.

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
