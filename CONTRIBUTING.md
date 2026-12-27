# 参与 BranchKite / Contributing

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

`npm.cmd run demo` 生成可直接打开的 `test-results/BranchKite.html`。仅在更新截图和动图时需要 FFmpeg，运行 `npm.cmd run docs:media`。完成构建和演示验证后，在 Windows 上运行 `npm.cmd run package:windows`，检查 `dist/` 中的 ZIP、离线演示和校验文件。

Open `test-results/BranchKite.html` after building the demo. To refresh screenshots and the animated walkthrough, install FFmpeg and run `npm.cmd run docs:media`. After building and testing the plugin and demo, run `npm.cmd run package:windows` on Windows to create the ZIP, offline demo and checksums in `dist/`.

发布正式版时，先将 `dist/` 中的 `BranchKite-windows.zip`、`BranchKite-demo.html` 和 `SHA256SUMS.txt` 原名上传到 Release 草稿，核对附件后再发布为最新版本。两份 README 使用 GitHub 的 `releases/latest` 链接，无需逐版修改。

Upload `BranchKite-windows.zip`, `BranchKite-demo.html` and `SHA256SUMS.txt` from `dist/` to the draft release without renaming them. Verify the assets before publishing it as the latest stable release. Both READMEs use GitHub’s `releases/latest` links and need no version edits.

## 提交改动 / Pull requests

说明原问题、复现条件、验证结果和仍未覆盖的场景。界面改动请附使用样例数据的截图。提交前检查作者邮箱和截图内容。请勿提交本机配置、私有项目路径、真实对话、令牌或个人日志。

Describe the original behavior, reproduction steps, checks run and any gaps. Use sample data for UI screenshots. Check the commit email and attachments before submitting. Keep personal settings, private paths, real conversations, credentials and local logs out of the change.
