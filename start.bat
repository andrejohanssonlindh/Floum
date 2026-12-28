@echo off
rem Starts Floum on Windows. See "Scan on your own computer" in README.md.
cd /d "%~dp0"
set "PATH=%USERPROFILE%\.local\bin;%PATH%"

where uv >nul 2>nul
if not errorlevel 1 goto run
echo Floum needs uv, a free tool from Astral that fetches the scanner's parts (https://docs.astral.sh/uv/).
set "answer="
set /p "answer=Install it now? [y/n] "
if /i not "%answer%"=="y" exit /b 1
rem Started from PowerShell 7, the older PowerShell would look for its modules in the wrong place.
set "PSModulePath="
powershell -NoProfile -ExecutionPolicy ByPass -Command "irm https://astral.sh/uv/install.ps1 | iex"
if errorlevel 1 goto failed

:run
uv run --project server --locked --no-dev --group app python start.py %*
if not errorlevel 1 exit /b 0

:failed
pause
exit /b 1
