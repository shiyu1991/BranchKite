![BranchKite for Codex · 分支、历史与工作树](docs/media/branchkite-for-codex.svg)

<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a>　 |　 <a href="docs/installation.md">安装与排错</a> · <a href="docs/guide.zh-CN.md">使用手册</a> · <a href="CONTRIBUTING.md">参与开发</a> · <a href="LICENSE">MIT</a></p>

**BranchKite for Codex** 把 Git 分支、提交记录和工作树放进 Codex 桌面端的右侧面板。可以一边与 Codex 协作，一边检查它改了哪些行、选择要提交的内容，或比较两个并行任务的工作树。

**Windows · 简体中文 / English**　独立开发，原名 GitToolBox。与 OpenAI、JetBrains 及其平台上的同名第三方插件无隶属关系。

![在样例仓库中浏览日志、打开文件差异、勾选文件并预览提交](docs/media/tour.gif)

*上图使用离线样例。点击分支可以查看历史，双击才会进入检出确认。*

## 从哪里开始

**[下载 Windows 安装包](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest/download/BranchKiteForCodex-windows.zip)** · **[下载离线演示](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest/download/BranchKiteForCodex-demo.html)** · [最新版本说明](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest)

可用 PowerShell 的 `Get-FileHash` 计算下载文件的 SHA-256，再与 [SHA256SUMS.txt](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest/download/SHA256SUMS.txt) 中同名文件的值核对。

**界面语言**　默认跟随 Codex。打开右上角「设置 → 界面语言」，可选「跟随 Codex」、简体中文或 English。切换立即生效，自动保存在本机。宿主未提供可识别的语言时，面板会参考浏览器语言，仍无法匹配时使用英文。提交原文、文件名和用户输入保持不变。

**先试用**　用浏览器打开单独下载的 [`BranchKiteForCodex-demo.html`](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest/download/BranchKiteForCodex-demo.html)，或解压安装包后打开与 `Install.cmd` 同目录的 `BranchKiteForCodex.html`。演示使用内置样例，提交、协作和 AI 回复均为模拟，不会修改你的仓库。从源码运行演示见[开发说明](CONTRIBUTING.md)。

**安装插件**　准备好 Node.js 22.13+、Git 2.38+、Codex CLI 和支持 MCP Apps 面板的 Codex 桌面端。

1. 将安装包或源码完整解压到固定目录，保留 `.agents` 和 `plugins` 两个目录。
2. 双击 `Install.cmd`。安装程序会校验面板及本地缓存，无需安装 npm 依赖。升级后重新打开面板。
3. 在 Codex 打开可信的本地 Git 项目，点右侧 **＋ → 新标签页 → BranchKite for Codex**。先核对面板左上角仓库和当前分支。

桌面端未提供会话目录时，Windows 商店版可通过同一窗口的项目首页和左栏选中项识别仓库。请保持这两处可见。遇到同名项目或多个根目录时，请手动核对路径。[安装、升级与卸载](docs/installation.md)

> [!IMPORTANT]
> 首次显示面板时默认会抓取已配置的远程，之后默认每 5 分钟抓取。可在面板设置关闭。抓取会更新远程跟踪记录，不会合并代码。希望完全离线体验时，请使用独立的演示文件。

**插件更新**　默认每天在面板可见且空闲时检查一次 GitHub 正式版。发现更新后，点左上角项目名右侧的「新版」提示即可查看版本并下载。校验通过后再点「确认退出后安装」即可预约本次升级，安装前可随时取消。右上角「设置」或「任务 → 版本」可为所有项目选择仅手动检查、提醒、自动下载或退出后自动安装。临时安装助手会在最后一个插件服务退出后复核文件并安装。退出 Codex 后请稍等几秒再打开。

**1.4.7 新功能**　文件名用颜色显示 Git 状态。未跟踪为红色，已修改为蓝色，新增为绿色。悬停可查看完整路径和状态。新版本提示移到了项目名右侧，点击即可查看版本和下载更新。[升级说明](docs/installation.md)

**分支更新**　在本地分支行点「… → 更新」。当前分支从上游直接快进，分叉时打开拉取预览。其他本地分支会先抓取自己的上游，确认后再快进，当前工作区保持不变。需要切换时可选「检出并更新」。

**拉取与合并**　点工具栏 ↓，从当前分支的上游直接快进。旁边的小箭头可预览拉取。分叉后自行选择合并或变基。Git 自动整合无冲突的内容。确认时默认勾选 Codex 智能合并，遇到文本冲突才发送相对路径、冲突块及少量上下文，可能消耗额度。草稿需核对后保存，调用失败时可直接手动处理。

## 三个常用场景

在「分支」的历史栏或「日志」顶部点「我」，按当前仓库的 Git 邮箱筛选。也可输入姓名或邮箱并选择多位作者。左右拖动分隔线调整列宽，双击复位。[查看 Git 功能覆盖与限制](docs/git-coverage.md)

| 我想做什么 | 在面板中操作 |
| --- | --- |
| 查看其他分支上的改动 | 在「分支」单击目标分支，进入「日志」查看提交和文件差异。用「比较」查看它与当前 HEAD 的差异。 |
| 只提交本次任务的一部分 | 进入「提交」勾选文件。普通未暂存文本还可按行或代码块选择。一个文件有两种版本时，用「仅暂存」提交索引里的内容。 |
| 让两个任务并行开发 | 在「任务」创建独立工作树，分别打开会话。回到目标工作树检查重叠文件、预演合并，再决定是否执行。 |

### 从提交定位到代码

![深色模式下的分支筛选、提交图和文件详情](docs/media/history.png)

按分支、作者、日期或路径缩小范围。支持比较两个提交、查看逐行归属以及追踪文件历史。远程分支默认显示本机已抓取的记录，点云朵可查询服务器。

### 把会话和工作树对应起来

![工作树和关联会话，显示当前目录、未提交的修改和占用提示](docs/media/worktrees.png)

面板区分当前会话、当前工作树和其他已关联会话。可以保存本地快照、检查文件冲突并在恢复前预览差异。快照和恢复点保存在 Git 引用里，重要文件仍应另做备份。

## 连接与数据

- 本地操作使用系统 Git 和 Node.js。仓库的 Git 钩子、过滤器和凭据助手可能运行。请只打开可信仓库。
- GitHub / GitLab 协作支持 PR、MR、议题、代码审查和流水线。连接项目后才读取平台数据。AI 起草和审查会在确认后调用本机 Codex CLI，可能消耗账号额度。
- 插件标识为 `branchkite-codex@branchkite-local`，技能为 `$branchkite-codex:branchkite-codex`。从 1.4.1 或更早版本升级时，旧版更新器无法识别新文件名。请在任务完成后退出 Codex，解压 `BranchKiteForCodex-windows.zip` 并运行一次 `Install.cmd`，恢复后续更新检查。

[完整使用手册](docs/guide.zh-CN.md) · [版本说明](https://github.com/shiyu1991/BranchKiteForCodex/releases/latest) · [反馈与隐私](SECURITY.md) · [第三方许可](plugins/gittoolbox/THIRD-PARTY-NOTICES.txt)

BranchKite for Codex 源码采用 [MIT 许可证](LICENSE)。
