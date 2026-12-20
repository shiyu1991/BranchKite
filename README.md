# GitToolBox for Codex · 0.2.0

独立开发的 Codex 本地 Git 面板。GitToolBox 是暂用名，与 JetBrains 和 IntelliJ 平台上同名的第三方插件没有隶属关系。本项目使用原创界面和实现。

## 快捷菜单与 Skill

点击当前分支名打开搜索菜单，可以按名称查找分支或操作。分支树单击预览，宽面板联动历史。点击 ↑↓ 比较已经抓取的上游。右键查看操作，鼠标悬停可查看不可用原因。

- 支持基于所选提交创建独立工作树、设置跟踪、重命名和删除已合入当前分支的本地分支。工作树在项目同级目录创建。
- 更新仅快进到已有远程跟踪记录，请先抓取。推送仅支持已有单一上游且仅领先的分支，不强推。合并把所选分支合入当前分支，变基将当前分支移至所选目标。冲突时停止并交由用户处理。
- 首次显示面板可能联网。自动抓取时间戳保存在 Git 公共目录，启动 Codex 但未打开面板时不会运行。旧版本已保存的间隔继续生效。
- 插件自带 [GitToolBox Skill](plugins/gittoolbox/skills/gittoolbox/SKILL.md)。安装后在新项目会话使用 `$gittoolbox:gittoolbox 打开分支面板`。仅安装 Skill 时可做只读诊断，面板需完整插件。
- 离线演示仅模拟检出和新建，其他写操作仅在安装版可用。

## 外观

面板自动跟随 Codex 的浅色和深色模式。启动及切换主题时优先使用宿主提供的文本、背景、选中、边框、焦点和 Git 状态配色。缺少某项颜色时使用对应的浅色或深色默认值。宿主未提供明暗模式时才跟随系统。切换外观不触发 Git 请求，也不会清除搜索、选中分支或正在填写的表单。

独立演示无法读取 Codex 的主题设置，打开时跟随浏览器的系统偏好。演示中的深浅切换按钮用于模拟宿主切换。

## 在 Windows 上使用

1. 保留完整目录，包括 .agents 文件夹。使用压缩包时先解压到打算长期保留的本地路径。
2. 确认本机已安装 Node.js 22.13+、Git 2.37+、支持本地插件的 Codex CLI 和支持 MCP Apps 会话面板的桌面客户端。成品已打包，使用时无需 npm install。
3. 双击 Install.cmd。它会注册当前目录为 gittoolbox-local 本地插件市场，并安装此插件。安装不会切换分支，不会向 Git 服务器发起请求。临时目录或整理文件后，请保留本地插件市场目录。
4. 在 Codex 打开本地 Git 项目会话，选择右侧面板 → ＋ → GitToolBox。若入口没有出现，先试新会话，等待运行中的任务完成后再重启桌面端。也可以发送一次“打开 GitToolBox”调用面板。
5. 核对左上角仓库，鼠标悬停可看完整路径。单击仓库名可输入其他可信项目的绝对路径。一个仓库有多个工作树时，选择正在开发的那份目录。

也可在本文件所在目录用 PowerShell 手动安装。

```powershell
codex.cmd plugin marketplace add (Get-Location).Path
codex.cmd plugin add gittoolbox@gittoolbox-local
codex.cmd plugin list --marketplace gittoolbox-local
```

## 常用操作

| 目标 | 操作 |
| --- | --- |
| 找分支 | 本地与远程分开列出。点目录折叠，点分组按钮切换平铺视图。按 / 或 Ctrl+F 搜索完整路径。列表用虚拟滚动渲染，不设 100 条分支上限。 |
| 找到最新远程分支 | 点「抓取」。远端列表是本机已有的 refs/remotes。单分支克隆、远程 refspec 受限、权限或认证失败都可能导致缺失。抓取不会改变当前分支。 |
| 切换分支 | 单击一行看最近提交，双击、右键「检出」或按 Enter 调出确认。远程分支优先复用明确跟踪它的本地分支，否则创建同名跟踪分支。已有同名不同上游时会拦截。 |
| 新建 | 右键分支选择「从此处新建分支」，或点击上方 ＋ 从当前提交创建。新建后切换到该分支，不自动设置上游。 |
| 了解状态 | ↑ 表示相对跟踪上游领先的提交数，↓ 表示落后。状态和工作区按 Git 状态项计数，未跟踪的整个文件夹可能算一项。外部程序完成 Git 操作后点刷新。 |
| 收藏和最近 | 点星标收藏，点工具栏星标筛选。时钟按钮按本地 HEAD reflog 最近记录显示最多 5 个曾切换的本地分支。 |
| 比较 | 从当前 HEAD 对比到所选分支的提交，查看双方独有的提交数量、文件清单、文本差异和目标版本的逐行归属。 |
| 历史和工作区 | 宽度达到 760 像素时分支树和提交图并排。窄面板点击「提交历史」浏览。选择提交查看相对第一父提交的差异。工作区支持已跟踪文件已暂存、未暂存的差异，未跟踪文件只列名称。 |
| 自动抓取 | 设置中选择关闭或 5、15、30、60 分钟。默认 5 分钟。首次打开面板自动抓取，打开快捷菜单或分支页时超过一分钟会补抓。可在设置中关闭。定时抓取仅在面板可见且空闲时执行，多个面板共享抓取时间。需在本地 Git 配好非交互认证。 |

## 工作区与数据

- 面板使用本地 Node.js 进程和系统 Git，通过标准输入输出与 Codex 通信。插件自身不启动 HTTP 服务，不包含遥测。面板的工作区结果经 MCP 工具的 _meta 返回给宿主。不把文件改动或分支列表写入普通对话输出。
- 自动选目录优先使用宿主提供的路径。仅有会话 ID 时，尝试只读查询本机 Codex 的 state_5.sqlite 中该 ID 对应的 cwd 字段。不会读取对话内容。数据库是客户端内部实现，版本变化、尚未保存的新会话或临时会话可能需要手动指定目录。
- 检出前核对工作树路径、目标、跟踪关系、占用情况及改动数量。90 秒内确认有效。执行前重查目标与工作区状态。Git 可以保留的本地修改会被带到目标分支。不会自动暂存、重置、强制覆盖或删除分支。请等正在操作同一目录的其他任务结束后再切换。
- 仅在可信仓库使用。检出可能运行仓库配置的钩子和过滤器。抓取会访问配置的远程，可能使用本机凭据助手。抓取使用 git fetch --all --no-prune --no-recurse-submodules，不会执行 pull。
- 收藏、分组与抓取间隔按仓库保存在面板本地存储。宿主禁用存储时只在当前面板有效。
- 暂不提供暂存或创建提交。逐行归属展示已提交版本，工作区取 HEAD。不会修改 Codex 原生分支菜单，也不在原生编辑器里插入行内标记。历史每次加载 60 条，单次浏览最多 1500 条。超长差异截断显示，单次 Git 数据超过保护限额会提示错误。

## 卸载

```powershell
codex.cmd plugin remove gittoolbox@gittoolbox-local
codex.cmd plugin marketplace remove gittoolbox-local
```

卸载只移除插件和本地市场注册。源代码和项目资料会保留。

## 开发和回归测试

在本目录运行以下命令。使用系统安装的 Chrome 或 Edge，其他浏览器路径可通过 CHROME_PATH 指定。测试创建临时本地仓库与 bare 远程，不使用外部 Git 服务。

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
npm.cmd run test:ui
node scripts/demo.mjs
node test/demo.mjs
```

test/codex.mjs 可通过 CODEX_EXE 指定 Codex 原生可执行文件进行集成测试。它使用独立的 CODEX_HOME，创建本地测试会话，无模型请求。test-results/GitToolBox.html 是离线演示，使用一次性仓库快照和模拟操作。修改插件版本时请同步更新清单、服务端和 UI 的版本号。依赖说明见 plugins/gittoolbox/THIRD-PARTY-NOTICES.txt。

## 参考资料

- [IntelliJ IDEA 分支管理](https://www.jetbrains.com/help/idea/manage-branches.html)
- [GitToolBox 功能说明](https://www.gittoolbox.com/docs/)
- [OpenAI 会话面板扩展](https://developers.openai.com/plugins/build/extensions)
- [OpenAI 本地插件打包](https://developers.openai.com/plugins/build/plugins)
