@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
echo GitToolBox for Codex 0.1.1
echo This adds the local marketplace and installs the plugin into Codex.
where node.exe >nul 2>&1 || goto needs
where git.exe >nul 2>&1 || goto needs
where codex.cmd >nul 2>&1 || goto needs
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" || goto needs
if not exist "plugins\gittoolbox\panel.html" goto error
call codex.cmd plugin marketplace add "%CD%" || goto error
call codex.cmd plugin add gittoolbox@gittoolbox-local || goto error
echo Ready. Open a local Git project, then Side panel ^> + ^> GitToolBox.
echo Restart Codex after active tasks finish if the panel is missing.
popd
if /i not "%~1"=="--quiet" pause
exit /b 0
:needs
echo Requires Node.js 22+, Git and Codex CLI on PATH.
:error
echo Installation incomplete. See README.md for manual installation.
popd
if /i not "%~1"=="--quiet" pause
exit /b 1
