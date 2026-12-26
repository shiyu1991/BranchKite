# BranchKite v1.2.0 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 新增简体中文与英文界面。默认跟随 Codex，在「设置 → 界面语言」可以随时切换并自动保存。面板会保留勾选的文件、正在编辑的草稿和 Git 原文。
- 提交信息草稿、审查与分析默认使用面板语言。生成提交信息时可指定语言，发送给模型和提交到 Git 分别确认。
- 分支历史与日志支持直接按「我」、姓名或邮箱筛选，支持多选作者。分栏可拖动调整，双击分隔线复位。
- 抓取显示进度，拉取与推送并排显示。分支和工作树操作更紧凑，操作记录在弹窗内滚动。

插件标识沿用 `gittoolbox@gittoolbox-local`，保留原有设置和本地快照路径。

## Changes

- The new Simplified Chinese and English interface follows Codex by default. Switch instantly in **Settings → Display language**. Selected files, unsubmitted drafts and Git data keep their original content.
- AI drafts, reviews and analysis use the panel language by default. Choose a different language for a commit draft when needed. Sending a diff to the model and creating a Git commit require separate confirmation.
- Use **Me**, names or email addresses to filter history by one or more authors in **Branches** and **Log**. Drag a divider to resize a pane or double-click it to reset.
- Fetch shows progress. Pull and push use paired arrows. Branch and worktree actions take up less space, and long activity logs scroll within the dialog.

The plugin ID, local settings and snapshot locations are unchanged.

## 文件选择 / Downloads

| 文件 / File | 用途 / Use |
| --- | --- |
| `BranchKite-v1.2.0-windows.zip` | 解压后运行 `Install.cmd`，含离线演示。 / Extract and run `Install.cmd`. Includes the demo. |
| `BranchKite-v1.2.0-demo.html` | 浏览器直接打开，使用内置样例。 / Open in a browser to try the sample project. |
| `SHA256SUMS.txt` | 对照下载文件的 SHA-256 摘要。 / Compare the SHA-256 values with your downloads. |

```powershell
Get-FileHash -Algorithm SHA256 .\BranchKite-v1.2.0-windows.zip
```

首次打开面板默认抓取远程。空白项目识别依赖 Windows 商店版 Codex 的界面结构。项目同名、根目录不唯一或控件不可见时，请核对后手动指定路径。

The panel fetches by default when first opened. Automatic detection on a blank project page depends on the Windows Store build of Codex. If project names collide, roots are ambiguous or controls are hidden, verify the directory manually.
