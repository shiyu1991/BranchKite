# 参与 BranchKite for Codex / Contributing

[中文首页](README.md) · [English](README.en.md) · [反馈与隐私 / Reporting](SECURITY.md)

## 维护范围 / Scope

1.1.x 优先修复缺陷、兼容性问题和性能退化，也欢迎改进文档、无障碍体验和测试。大范围改动请先说明实际使用场景。涉及安全或隐私的问题请按 [SECURITY.md](SECURITY.md) 私下反馈。

The 1.1.x line focuses on fixes, compatibility and performance regressions. Documentation, accessibility and test improvements are welcome. Discuss large changes first. Report sensitive issues privately.

## 本地验证 / Local checks

请在完整源码目录中运行。需要 Node.js 22.13+、Git 2.38+、Codex CLI 和 Chrome 或 Edge。浏览器安装在其他位置时可设置 `CHROME_PATH`。

Use a source checkout with Node.js 22.13+, Git 2.38+, the Codex CLI, and Chrome or Edge. Set `CHROME_PATH` for a nonstandard browser location.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
npm.cmd run test:ui
$env:CODEX_EXE = (Get-Command codex.exe).Source
node test/codex.mjs
npm.cmd run demo
node test/demo.mjs
```

- UI 源码在 `ui/`，插件在 `plugins/gittoolbox/`。提交前重新构建，一并更新生成的面板、许可证和第三方声明。不要手改生成的文件。
- 测试只使用 `test-results/` 下的临时仓库、本地裸远程和独立的 Codex 配置目录。不要连接真实远程或使用个人账号测试。
- Git 操作限定名称并逐项传参。写入在预览与执行时均校验目标。保留确认票据、工作树占用检查和分支保护。

Edit the UI in `ui/` and the plugin in `plugins/gittoolbox/`. Rebuild and include any changes to the generated panel and license files. Use only isolated repositories, local bare remotes and a separate Codex home under `test-results/`. Keep Git commands allowlisted with separate arguments. Validate write targets at preview and execution time. Preserve confirmation tickets, worktree occupancy checks and branch protections.

## 演示和打包 / Demo and packaging

`npm.cmd run demo` 生成可直接打开的 `test-results/BranchKiteForCodex.html`。仅在更新截图和动图时需要 FFmpeg，运行 `npm.cmd run docs:media`。完成构建和演示验证后，在 Windows 上运行 `npm.cmd run package:windows`，检查 `dist/` 中的 ZIP、离线演示和校验文件。

Open `test-results/BranchKiteForCodex.html` after building the demo. To refresh screenshots and the animated walkthrough, install FFmpeg and run `npm.cmd run docs:media`. After building and testing the plugin and demo, run `npm.cmd run package:windows` on Windows to create the ZIP, offline demo and checksums in `dist/`.

## 自动发版 / Automated releases

1. 同步更新 `package.json`、`package-lock.json`、`plugins/gittoolbox/server.mjs`、`ui/bridge.js` 和 `Install.cmd` 的版本，更新 `docs/release-notes.md` 的标题和中英文说明。运行 `npm.cmd run build`，一起提交生成的 `panel.html` 和 `plugin.json`。清单的版本和面板摘要在构建最后写入，提前手改版本会让 Codex 缓存不完整的文件。推送前核对 Git 身份，使用 GitHub 提供的 noreply 邮箱。
2. 可先在 [发版工作流](https://github.com/shiyu1991/BranchKiteForCodex/actions/workflows/release.yml) 中点击 **Run workflow** 手动试跑。试跑只测试和打包，不发布。正式发布时，确认当前位于 `main`，将测试过的提交和对应版本标签一起推送。

Update the version in the five files above and the bilingual notes in `docs/release-notes.md`. Run `npm.cmd run build` and commit both generated files. The build writes the manifest version and panel digest last so Codex can cache a complete build. Use your GitHub noreply identity. Select **Run workflow** on the [release workflow page](https://github.com/shiyu1991/BranchKiteForCodex/actions/workflows/release.yml) for a test build without publishing. To publish from `main`, push the tested commit and its matching stable tag together.

```powershell
if ((git branch --show-current) -ne 'main' -or (git status --porcelain)) { throw 'Expected a clean main branch' }
$tag = 'v' + (Get-Content -Raw package.json | ConvertFrom-Json).version
git tag -a $tag -m "BranchKite for Codex $tag"
if ($LASTEXITCODE -eq 0) { git push --atomic origin refs/heads/main:refs/heads/main "refs/tags/$tag" }
```

只有新推送的 `vX.Y.Z` 标签会发布。Windows 测试通过后，工作流用 GitHub 内置令牌上传 `BranchKiteForCodex-windows.zip`、`BranchKiteForCodex-demo.html` 和 `SHA256SUMS.txt`，核对草稿中的三个文件后公开。工作流随后会从版本页和最新版本链接下载文件，与构建产物逐字节核对。上传中断可重跑失败的发布任务，若文件摘要不符，请先检查草稿。不要移动已发布的标签。

Only a new `vX.Y.Z` tag can publish. After the Windows tests pass, the workflow uses the built-in GitHub token to upload the three files and verify their digests before publication. After publication it downloads the files again through the versioned links and the latest links in both READMEs, then compares them with the tested build. Rerun a failed publish job after an interrupted upload. Inspect the draft first if any digest differs. Never move a published tag.

## 提交改动 / Pull requests

说明原问题、复现条件、验证结果和仍未覆盖的场景。界面改动请附使用样例数据的截图。提交前检查作者邮箱和截图内容。请勿提交本机配置、私有项目路径、真实对话、令牌或个人日志。

Describe the original behavior, reproduction steps, checks run and any gaps. Use sample data for UI screenshots. Check the commit email and attachments before submitting. Keep personal settings, private paths, real conversations, credentials and local logs out of the change.
