@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
echo BranchKite for Codex 1.4.5
echo This adds the local marketplace and installs the plugin into Codex.
echo 将添加本地插件市场并安装 BranchKite for Codex。
where node.exe >nul 2>&1 || goto needs
where git.exe >nul 2>&1 || goto needs
set "CODEX_CLI=codex.exe"
where codex.exe >nul 2>&1 || set "CODEX_CLI=codex.cmd"
where %CODEX_CLI% >nul 2>&1 || goto needs
node -e "process.exit(process.versions.node.split('.')[0] > 22 || (process.versions.node.split('.')[0] == 22 && process.versions.node.split('.')[1] >= 13) ? 0 : 1)" || goto needs
node "plugins\gittoolbox\panel.mjs" --source || goto error
node "scripts\migrate.mjs" --relocate || goto error
call %CODEX_CLI% plugin marketplace add "%CD%" || goto error
node "plugins\gittoolbox\panel.mjs" --current >nul 2>&1
if errorlevel 1 call %CODEX_CLI% plugin add branchkite-codex@branchkite-local || goto error
node "plugins\gittoolbox\panel.mjs" --installed || goto error
node "scripts\migrate.mjs" --finish || goto error
echo Ready. Open a local Git project, then Side panel ^> + ^> BranchKite for Codex.
echo Restart Codex after active tasks finish if the panel is missing.
echo 已安装。打开本地项目，在右侧面板点 + 选择 BranchKite for Codex。如未显示，请在任务结束后重启 Codex。
popd
if /i not "%~1"=="--quiet" pause
exit /b 0
:needs
echo Requires Node.js 22.13+, Git and Codex CLI on PATH.
echo 请确认已安装 Node.js 22.13 或更高版本、Git 和 Codex CLI 并添加到 PATH。
:error
echo Installation incomplete. See README.md for manual installation.
echo 安装未完成，请按 README.md 的说明手动安装。
popd
if /i not "%~1"=="--quiet" pause
exit /b 1
