@echo off
chcp 65001 > nul
title HotKeyPaster - Удаление
echo Удаление HotKeyPaster из автозагрузки...
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" ^
    /v HotKeyPaster /f > nul 2>&1
echo Готово. Файлы приложения не удалены — сотрите папку вручную, если нужно.
pause
