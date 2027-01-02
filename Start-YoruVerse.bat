@echo off
setlocal EnableExtensions DisableDelayedExpansion
title YoruVerse Startup
echo Starting YoruVerse...
pushd "%~dp0" || goto folder
if not exist "startup.cjs" goto folder
where node.exe >nul 2>&1
if errorlevel 1 goto missing
node.exe startup.cjs
echo Server exited with code %errorlevel%. Check .startup.log in this folder.
popd
goto finish
:folder
echo Extract the whole ZIP first. Open the extracted YoruVerse folder.
goto finish
:missing
echo Node.js was not found. Install Node.js 24 with npm, then reopen this file.
:finish
pause
