@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
echo BranchKite for Codex 1.1.4
echo This adds the local marketplace and installs the plugin into Codex.
where node.exe >nul 2>&1 || goto needs
where git.exe >nul 2>&1 || goto needs
set "CODEX_CLI=codex.exe"
where codex.exe >nul 2>&1 || set "CODEX_CLI=codex.cmd"
where %CODEX_CLI% >nul 2>&1 || goto needs
node -e "process.exit(process.versions.node.split('.')[0] > 22 || (process.versions.node.split('.')[0] == 22 && process.versions.node.split('.')[1] >= 13) ? 0 : 1)" || goto needs
if not exist "plugins\gittoolbox\panel.html" goto error
call %CODEX_CLI% plugin marketplace add "%CD%" || goto error
call %CODEX_CLI% plugin add gittoolbox@gittoolbox-local || goto error
echo Ready. Open a local Git project, then Side panel ^> + ^> BranchKite.
echo Restart Codex after active tasks finish if the panel is missing.
popd
if /i not "%~1"=="--quiet" pause
exit /b 0
:needs
echo Requires Node.js 22.13+, Git and Codex CLI on PATH.
:error
echo Installation incomplete. See README.md for manual installation.
popd
if /i not "%~1"=="--quiet" pause
exit /b 1
