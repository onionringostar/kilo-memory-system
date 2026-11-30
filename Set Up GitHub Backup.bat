@echo off
rem One-time setup: private GitHub backup of your AI memory and of every new project.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0system\setup-github.ps1"
