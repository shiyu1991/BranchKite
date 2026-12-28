# BranchKite for Codex v1.4.4 · Windows

[简体中文](../README.md) · [English](../README.en.md) · [安装与排错 / Setup](installation.md)

## 本版变化

- 点本地分支旁的「… → 更新」即可查询它的上游，即使列表暂时没有显示落后。菜单会显示实际跟踪的远程分支。
- 当前分支沿用工具栏的直接拉取。工作区干净时只做快进，分叉时打开拉取预览，由你选择合并或变基。
- 更新其他本地分支时，先抓取该分支的上游，再核对提交号并确认快进。当前分支、暂存区和工作区保持不变。目标已分叉或被其他工作树占用时停止。
- 需要切换分支时可选「检出并更新」或「检出并变基到…」。检出后，变基需单独确认。

## Changes

- Choose **… → Update** on a local branch to check its upstream, even if the branch list shows no incoming commits. The menu shows the tracked remote branch.
- Updating the current branch uses the same quick pull as the toolbar. It fast-forwards a clean working tree or opens a pull preview if histories diverge.
- For another local branch, fetch its upstream and review the commit IDs before confirming a fast-forward. The current branch, index and working tree stay unchanged. The update stops if the branch has diverged or is checked out in another worktree.
- Choose **Check out and update** or **Check out and rebase onto…** to switch branches first. Rebasing requires a separate confirmation after checkout.

## 升级提示 / Upgrading

- 从 1.4.1 或更早版本升级时，请等任务结束后退出 Codex，解压新版并运行一次 Install.cmd，以恢复更新检查。
- If you use 1.4.1 or earlier, finish active tasks, exit Codex, extract this release and run Install.cmd once to restore update checks.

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
