@echo off
rem HotKeyPaster v4.1 - run via Python (window mode)
title HotKeyPaster
where pythonw >nul 2>&1
if errorlevel 1 (
    echo Python was not found in PATH.
    echo Install Python 3.8+ from https://python.org and check "Add to PATH".
    pause
    exit /b 1
)
pythonw "%~dp0main.py"
