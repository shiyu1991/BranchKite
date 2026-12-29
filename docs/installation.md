# BranchKite for Codex · Windows 安装指南 / Windows setup

[简体中文首页](../README.md) · [English home](../README.en.md) · [使用手册](guide.zh-CN.md)

## 安装前 / Before installation

在 PowerShell 中确认以下命令能输出版本号。请准备 Node.js 22.13 以上版本、Git 2.38 以上版本和支持本地插件的 Codex 桌面端及 CLI。界面默认跟随 Codex，在「设置 → 界面语言」可以固定使用简体中文或英文。

In PowerShell, check that each command prints a version. Use Node.js 22.13+, Git 2.38+, and Codex Desktop and CLI with local plugin support. Open **Settings → Display language** to follow Codex (default) or select Simplified Chinese or English.

```powershell
node --version
git --version
codex --version
```

## 安装 / Install

1. 将 `BranchKiteForCodex-windows.zip` 完整解压到固定目录，例如 `D:\Tools\BranchKiteForCodex`。在 `Install.cmd` 旁应当能看到 `.agents` 和 `plugins`。不要直接在压缩包中运行。
   Extract the entire `BranchKiteForCodex-windows.zip` archive to a permanent location. Keep `.agents` and `plugins` beside `Install.cmd`. Do not run the installer from inside the ZIP.
2. 双击 `Install.cmd`。看到 `Ready` 后再关闭窗口。既有用户如要换目录，先阅读下方升级说明。
   Double-click `Install.cmd` and wait for `Ready`. If moving an existing installation, see the upgrade section first.
3. 在 Codex 中打开可信 Git 项目，点右侧标签栏的 **＋**，在新标签页的「打开」区域选择 **BranchKite for Codex**。若未显示，查看「…」更多工具，将它固定为快捷方式。
   Open a trusted local Git project in Codex. Click **＋** on the right tab bar, then select **BranchKite for Codex** under **Open**. Check **…** for more tools and pin the shortcut if needed.
4. 检查左上角仓库名，悬停查看路径，点设置核对版本。首次显示时默认执行抓取。如需离线试用 BranchKite for Codex，请用浏览器打开与 `Install.cmd` 同目录的 `BranchKiteForCodex.html` 或单独下载的 `BranchKiteForCodex-demo.html`。
   Check the repository name and hover over it to see its path. Confirm the version in settings. The first launch may fetch from remotes. To try BranchKite for Codex offline, open `BranchKiteForCodex.html` next to `Install.cmd` or the standalone `BranchKiteForCodex-demo.html` in your browser.

也可在安装目录运行以下命令。插件 ID 为 `branchkite-codex@branchkite-local`。
Alternatively, run these commands in the extracted directory. The plugin ID is `branchkite-codex@branchkite-local`.

```powershell
node plugins/gittoolbox/panel.mjs --source
codex plugin marketplace add (Get-Location).Path
codex plugin add branchkite-codex@branchkite-local
node plugins/gittoolbox/panel.mjs --installed
codex plugin list --marketplace branchkite-local
```

## 排错 / Troubleshooting

| 现象 / Symptom | 处理 / What to check |
| --- | --- |
| 只有聊天内嵌卡片 / Inline card only | 使用右侧新标签页入口，无需发消息。 / Use the right panel's new tab page. No message is required. |
| 未获取到当前项目目录 / No project directory | 展开左栏并显示项目首页，点「重新识别」。同名、多根目录或系统不支持时，点「手动指定目录」输入完整路径。 / Show both the sidebar and project home screen, then retry. For ambiguous projects, enter an absolute path. |
| 未能显示面板 / Panel unavailable | 核对 CLI、Node.js 与 Git 均可用。在设置中确认已启用插件。关闭旧标签页，等任务完成后重启 Codex。 / Check the CLI, Node.js, Git, and plugin status. Close old tabs and restart Codex after active tasks finish. |
| 分支不全 / Missing branches | 点云朵查询服务器，确认权限和抓取范围。 / Use the cloud button to query the server. Check permissions and fetch refspecs. |

## 升级和卸载 / Upgrade and uninstall

1.4.1 及更早版本的更新器无法识别新文件名。请等任务结束并退出 Codex，解压新版后运行一次 `Install.cmd`。如果解压目录变了，请先保留原目录，安装器会核对旧市场并切换到新目录。确认新版可用后再整理旧文件。Git 恢复点、项目规则和更新设置使用原存储路径。上方 CLI 命令只适用于全新安装。

Versions through 1.4.1 cannot recognize the new file names. To upgrade from those versions, finish running tasks, exit Codex, extract the new build and run `Install.cmd`. When the folder changes, keep your original folder until the installer has switched the marketplace to the new location and you have verified the upgrade. Recovery refs, repository rules and update preferences keep their storage paths. The CLI steps above are for fresh installs.

从 1.3.0 起，「设置 → 插件更新」对同一 Codex 主目录下的所有项目生效。默认在工具栏提醒正式版更新。可单次预约升级，也可确认开启自动安装。从 1.4.6 起，临时安装助手在预约生效并完成校验后启动，等待最后一个 BranchKite for Codex 服务退出。请在任务完成后退出 Codex，稍等几秒让安装完成。关闭面板不一定会结束服务。

如果旧版一直显示“已就绪”，在「任务 → 版本 → 本地版本 · 安装与回退」手动切换至 v1.4.7 并确认。若列表没有新版，请保留原目录，退出 Codex 后解压新安装包并运行一次 Install.cmd。

升级后重新打开面板。若缓存的面板文件与清单不符，BranchKite for Codex 会从已注册的本地安装目录恢复匹配的文件。若提示版本不匹配，请完整解压同一版本的安装包并运行 `Install.cmd`，不要单独复制文件。已打开的会话仍使用旧服务时，待任务完成后重启 Codex。

Reopen the panel after an upgrade. If the cached panel fails validation, BranchKite for Codex checks the registered local installation for a matching copy. If a mismatch persists, extract the full package and run `Install.cmd`. Restart Codex after active tasks finish if an open session still uses the old service.

同一路径升级时，先保留一份完整旧目录，更新文件后重新运行安装程序。切换目录时先记录原路径，在任务完成后用以下命令移除旧注册，再从新目录安装。回退时从保留的旧目录重新安装。

Starting with 1.3.0, Settings → Plugin updates controls all projects using the same Codex home. The default is a toolbar notice for stable releases. You can schedule a single upgrade or explicitly enable automatic installation. Starting with 1.4.6, a temporary helper waits for all BranchKite for Codex services to exit. Closing a panel may leave its service running. Finish active work, exit Codex and allow a few seconds for installation. If an older version is stuck at “ready”, switch to v1.4.7 in **Tasks → Versions** or exit Codex, extract the Windows ZIP to a permanent folder and run Install.cmd once.

For an in-place upgrade, keep a complete backup, update the files and run the installer again. When changing directories, note the original path and remove the old registration after active tasks finish. Install from the new directory. To roll back, reinstall from the saved folder.

```powershell
codex plugin remove branchkite-codex@branchkite-local
codex plugin marketplace remove branchkite-local
```

以上操作移除插件和本地市场注册。保留源码、仓库和 Git 快照。如需彻底卸载，到此停止。
These commands remove the plugin and marketplace registration. They leave source files, repositories and Git snapshots in place. Stop here to uninstall.
