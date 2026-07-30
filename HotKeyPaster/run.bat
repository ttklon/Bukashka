@echo off
chcp 65001 > nul
title HotKeyPaster v4
echo Запуск HotKeyPaster (Python-режим)...
echo Лог: hotkey.log
echo.
pythonw main.py
if errorlevel 1 (
    echo.
    echo Что-то пошло не так — смотрите hotkey.log
    pause
)
