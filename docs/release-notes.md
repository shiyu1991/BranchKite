# BranchKite for Codex v1.4.3 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- Windows 安装包、解压目录和两份离线演示统一使用 BranchKiteForCodex。插件会按新文件名检查更新。
- 从 1.4.1 或更早版本升级时，旧版更新器无法识别新文件名。请等任务完成后退出 Codex，解压新版并运行一次 Install.cmd。更新偏好保持不变。

## Changes

- The Windows archive, extracted folder and both offline demos now use BranchKiteForCodex. The updater checks for the new filenames.
- Versions through 1.4.1 cannot recognize the new filenames. After active tasks finish, exit Codex, extract this release and run Install.cmd once to restore update checks. Your update preferences are preserved.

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
