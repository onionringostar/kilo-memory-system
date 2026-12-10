@echo off
rem Starts your AI model in Unsloth, connects Kilo to it and opens Kilo. Keep the window open while you use the AI.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0system\start-ai.ps1" %*
