@echo off
rem HotKeyPaster v4.1 - build standalone EXE via PyInstaller
title HotKeyPaster - Build EXE
setlocal
cd /d "%~dp0"

echo ==================================================
echo    HotKeyPaster v4.1 - Build EXE
echo ==================================================
echo.

echo [1/5] Checking Python...
where python >nul 2>&1
if errorlevel 1 (
    echo ERROR: Python not found in PATH.
    echo Install Python 3.8+ from https://python.org
    echo During install, check "Add Python to PATH".
    pause
    exit /b 1
)
python --version
echo    OK
echo.

echo [2/5] No third-party dependencies - stdlib only.
echo    OK
echo.

echo [3/5] Installing PyInstaller...
python -m pip install --upgrade pip >nul
python -m pip install pyinstaller
if errorlevel 1 (
    echo ERROR: Failed to install PyInstaller.
    pause
    exit /b 1
)
echo    OK
echo.

echo [4/5] Building HotKeyPaster.exe...
pyinstaller --onefile --windowed --name HotKeyPaster --clean main.py
if errorlevel 1 (
    echo ERROR: Build failed.
    pause
    exit /b 1
)

if exist "dist\HotKeyPaster.exe" (
    copy /Y "dist\HotKeyPaster.exe" "HotKeyPaster.exe" >nul
    echo    Built: HotKeyPaster.exe
) else (
    echo ERROR: EXE not produced.
    pause
    exit /b 1
)
echo.

echo [5/5] Adding to Windows autostart (silent mode)...
set "EXEPATH=%~dp0HotKeyPaster.exe"
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" ^
    /v HotKeyPaster /t REG_SZ /d "\"%EXEPATH%\" --silent" /f >nul
echo    Autostart entry added.
echo.

echo ==================================================
echo    Done! Launching HotKeyPaster.exe...
echo ==================================================
echo Default hotkey: Ctrl+Alt+Z inserts an empty table.
echo A tray icon should appear in the notification area.
echo.

start "" "%EXEPATH%"
timeout /t 2 >nul
pause
endlocal
