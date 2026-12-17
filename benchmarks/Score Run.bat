@echo off
rem Scores the newest run folder. To score another one, drag its folder onto this file.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. & pause & exit /b 1)
node --no-warnings bench.mjs score %1
pause
