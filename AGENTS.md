# BranchKite for Codex

面向 Codex 会话侧栏的独立 Git 面板。主代码目录为 plugins/gittoolbox，Preact 来源在 ui。使用随包的 Skill 解释操作，避免在模型端复现面板私有 API。

- 改动前检查 git status、README.md 和 docs/progress.md。保留未提交的用户更改。
- Git 命令必须使用独立参数和受控操作名。写操作在准备和执行时均校验目标。保留确认票据、工作树占用和本地分支保护。
- 数据来源区分工作目录、当前 HEAD、选中引用及远程跟踪记录。浏览历史不切换分支。主题跟随宿主。
- npm ci 后执行 npm run build、npm test、npm run test:ui。生成的 panel.html 与依赖声明随代码一起更新。运行 node test/codex.mjs 验证插件和技能发现，Windows 使用 CODEX_EXE 指向 codex.exe。
- 测试只用 test-results 下的隔离仓库、本地裸远程和独立 CODEX_HOME。不向生产远程执行测试操作。
- 发版同步更新 package.json、锁文件、plugin.json、server.mjs、bridge.js、Install.cmd 和 README。
