@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang. Unduh dari https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules (
  echo Menginstal dependensi...
  call npm install
)
start "" http://localhost:3780
node server.js
