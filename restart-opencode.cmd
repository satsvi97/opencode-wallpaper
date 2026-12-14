@echo off
chcp 65001 >nul
echo Останавливаю OpenCode и фоновый процесс...
taskkill /IM OpenCode.exe /F >nul 2>&1
taskkill /IM opencode-cli.exe /F >nul 2>&1
timeout /t 2 /nobreak >nul
echo Запускаю заново...
start "" "%LOCALAPPDATA%\Programs\ai.opencode.desktop\OpenCode.exe"
