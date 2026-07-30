@echo off
rem HotKeyPaster v4.1 - remove from autostart
title HotKeyPaster - Uninstall
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v HotKeyPaster /f >nul 2>&1
echo HotKeyPaster removed from autostart.
echo Application files were NOT deleted - remove the folder manually if needed.
pause
