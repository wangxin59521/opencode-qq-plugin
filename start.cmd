@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist logs mkdir logs
echo [%date% %time%] starting bridge>> logs\bridge.log
node src\index.js >> logs\bridge.log 2>&1
echo [%date% %time%] bridge exited with %errorlevel%>> logs\bridge.log
pause
