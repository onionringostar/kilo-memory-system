@echo off
rem Runs the test suite by itself. See README.md in this folder.
title Kilo Tests
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. & pause & exit /b 1)
rem The tests run in their own copy of Node, so they survive when the AI closes "node" by name.
if not exist suite\cache mkdir suite\cache
for /f "delims=" %%N in ('node -p "process.execPath"') do copy /y "%%N" suite\cache\test-runner.exe >nul 2>nul
if not exist suite\cache\test-runner.exe (echo Could not prepare the test runner. & pause & exit /b 1)
suite\cache\test-runner.exe --no-warnings suite\run.mjs %*
pause
