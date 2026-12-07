@echo off
REM Keeps the LiveKit agent alive through short DNS / network drops.
REM Usage: double-click this file, or run: run_agent.bat
cd /d "%~dp0"

:loop
echo.
echo ============================================================
echo  Starting Telugu voice agent...
echo ============================================================
.venv\Scripts\python.exe agent.py dev
echo.
echo Agent exited (code %errorlevel%). Restarting in 5 seconds...
echo Press Ctrl+C twice to stop.
ping -n 6 127.0.0.1 >nul
goto loop
