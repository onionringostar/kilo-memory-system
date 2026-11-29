@echo off
rem Puts the Memory System into Kilo. Run it once after downloading, and again if Kilo stops remembering.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0system\repair.ps1"
