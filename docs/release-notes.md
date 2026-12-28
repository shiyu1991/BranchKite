# BranchKite for Codex v1.4.1 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 仓库改名为 BranchKiteForCodex，首页横幅、双语下载链接和插件更新地址已同步。原有发布历史保留。
- 从 1.4.0 或更早版本升级，请等任务完成后退出 Codex，解压本页安装包并运行 Install.cmd。旧版无法自动跟随新仓库地址。安装器会迁移旧插件，更新偏好保持不变。

## Changes

- The repository is now BranchKiteForCodex. The banner, both READMEs and the updater use the new name. Existing releases remain available.
- Upgrading from 1.4.0 or earlier? Finish active tasks and exit Codex, then extract the Windows package and run Install.cmd once. Earlier updaters cannot follow the renamed repository. The installer migrates the legacy plugin and keeps update preferences.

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
