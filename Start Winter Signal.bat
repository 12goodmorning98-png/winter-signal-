@echo off
cd /d "%~dp0"
set "WINTER_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%WINTER_NODE%" set "WINTER_NODE=node.exe"
"%WINTER_NODE%" start-local.mjs
if errorlevel 1 pause
