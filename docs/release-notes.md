# BranchKite v1.2.2 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 修复升级后显示旧版面板的问题。构建过程在界面准备好后才写入新版清单，安装及更新会核对界面版本和文件摘要。
- 打开面板时若缓存不完整，插件会从已注册的本地安装目录恢复匹配的界面。若没有匹配文件，会提示重新安装。
- 升级后请重新打开面板。已在运行的旧服务如未刷新，请在任务结束后重启 Codex。

## Changes

- The build publishes the versioned manifest after the panel is ready. Installation and updates verify the panel version and file digest.
- When the cached panel is missing or out of date, BranchKite restores a matching copy from the registered local installation. If no copy matches, the panel requests a reinstall.
- Reopen the panel after upgrading. If the previous service is still running, restart Codex after active tasks finish.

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
