# BranchKite v1.2.1 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 中英文首页的下载链接会自动指向最新正式版。安装包与离线演示使用固定文件名，均可通过 `SHA256SUMS.txt` 校验。
- 推送稳定版本标签后，GitHub Actions 自动验证 Git 操作、面板界面、Codex 插件识别和中英文离线演示。测试通过后才会打包，上传的附件校验通过后才会公开发布。
- 离线演示从项目清单读取版本号，避免升级后仍显示旧版本。

插件标识沿用 `gittoolbox@gittoolbox-local`，保留原有设置和本地快照路径。

## Changes

- Both READMEs now link directly to the latest stable downloads. The Windows package and offline demo have fixed filenames and matching entries in `SHA256SUMS.txt`.
- Stable tags trigger GitHub Actions tests for Git operations, the panel, Codex plugin discovery and the bilingual demo. Packaging starts after the tests pass. GitHub publishes the release after verifying the uploaded files.
- The offline demo reads the version from the project manifest so it stays in sync with the plugin.

The plugin ID, local settings and snapshot locations are unchanged.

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
