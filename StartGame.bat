@echo off
setlocal
title CHAOS COURSE - LAN Server
cd /d "%~dp0"

rem Clear any Node options from other tools so the server can listen on all network adapters.
set "NODE_OPTIONS="

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" (
    set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
  ) else (
    echo.
    echo Node.js was not found on this PC.
    echo Install it once from https://nodejs.org  ^(LTS version^), then run StartGame.bat again.
    echo.
    pause
    exit /b 1
  )
)

"%NODE_EXE%" server\server.js --open
if errorlevel 1 (
  echo.
  echo The server stopped with an error. Read the messages above.
  pause
)
endlocal
