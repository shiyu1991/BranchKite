# 反馈与隐私 / Reporting and privacy

## 私下反馈 / Private reports

如果问题可能导致误写仓库、越权操作或泄露数据，请不要在公开议题、拉取请求或截图中披露细节。若仓库的 **Security** 页面提供 **Report a vulnerability**，请从那里私下提交。入口不可用时，请只向维护者索取私下联系方式，等获得渠道后再提供细节。

For potential data loss, unintended writes or data exposure, keep the details out of public issues, pull requests and screenshots. Use **Security → Report a vulnerability** if available. Otherwise, ask the maintainer for a private contact channel before sharing details.

请提供插件、Codex、操作系统、Node.js 和 Git 版本，描述影响范围、预期行为和实际结果。复现请使用全新的本地样例仓库。无需提供真实源码、仓库地址、账号邮箱、令牌、完整日志或 Codex 配置。

Include the plugin, Codex, OS, Node.js and Git versions. Describe the impact, expected behavior and observed result using a fresh sample repository. Omit private code, remote URLs, account emails, credentials, full logs and Codex configuration.

## 使用时的数据流 / Data flow

- **本地仓库**　只打开可信目录。面板调用系统 Git，仓库配置的钩子、过滤器及凭据助手可能运行。写入前请核对路径、分支、文件和远程目标。
- **项目识别**　优先使用宿主目录。空白项目页上，Windows 兼容逻辑会核对当前 Codex 窗口的项目控件，并只读查询本机已注册的项目。无法唯一匹配时保留手动选择。
- **网络**　面板默认首次显示和可见空闲期间定时抓取远程。平台协作、版本查询和 AI 功能也可能访问外部服务。发送前检查预览内容。离线演示只使用样例数据。

Open trusted directories only. Git may run repository hooks, filters and credential helpers. Check paths, refs, files and remotes before confirming writes. When Codex supplies no directory, the Windows fallback checks project controls in the same window and reads local project registrations. An ambiguous match requires manual selection.

Automatic fetch is enabled by default on first display and periodically while the panel is visible and idle. Collaboration, updates and AI features can also contact external services. Review the preview before sending. The standalone demo uses only sample data.

[使用手册 / Chinese manual](docs/guide.zh-CN.md) · [安装与排错 / Setup](docs/installation.md)
