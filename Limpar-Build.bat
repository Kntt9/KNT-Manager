@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Limpar-Build.ps1" -Confirmar
set "status=%errorlevel%"
pause
exit /b %status%
