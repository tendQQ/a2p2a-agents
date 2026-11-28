@echo off
rem a2p2a launcher for Windows. Usage: a2p2a.cmd [command]
setlocal
set "HERE=%~dp0"
node --disable-warning=ExperimentalWarning "%HERE%bin\shen.mjs" %*
endlocal & exit /b %errorlevel%
