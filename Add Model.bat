@echo off
rem Adds another Unsloth model to your list (settings\models.json).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0system\add-model.ps1" %*
