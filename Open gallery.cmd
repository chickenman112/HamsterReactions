@echo off
setlocal
cd /d "%~dp0"
where py.exe >nul 2>&1
if errorlevel 1 (
    python -B gallery.py
) else (
    py -3 -B gallery.py
)
if errorlevel 1 (
    echo Python 3.10 or newer is needed for the local server. Open index.html to browse without it.
    pause
)
