@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. & pause & exit /b 1)
node --no-warnings blitzkrieg\blitz.mjs play %1
pause
