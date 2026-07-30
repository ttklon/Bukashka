@echo off
chcp 65001 > nul
title HotKeyPaster v4 - Сборка
color 0A

echo ==================================================
echo    HotKeyPaster v4.0 - Установка и сборка EXE
echo ==================================================
echo.

:: [1/5] Проверка Python
echo [1/5] Проверка Python...
python --version > nul 2>&1
if errorlevel 1 (
    echo ОШИБКА: Python не найден.
    echo Установите Python 3.8+ с https://python.org
    echo При установке отметьте "Add Python to PATH".
    pause
    exit /b 1
)
python --version
echo    OK
echo.

echo [2/5] Зависимостей нет (используется только stdlib).
echo    OK
echo.

echo [3/5] Установка PyInstaller...
pip install pyinstaller --quiet
if errorlevel 1 (
    echo ОШИБКА: не удалось установить PyInstaller.
    pause
    exit /b 1
)
echo    OK
echo.

echo [4/5] Сборка HotKeyPaster.exe...
pyinstaller --onefile --windowed --name HotKeyPaster --clean main.py
if errorlevel 1 (
    echo ОШИБКА: сборка не удалась.
    pause
    exit /b 1
)

if exist dist\HotKeyPaster.exe (
    copy /Y dist\HotKeyPaster.exe HotKeyPaster.exe > nul
    echo    Собрано: HotKeyPaster.exe
) else (
    echo ОШИБКА: EXE не создан.
    pause
    exit /b 1
)
echo.

echo [5/5] Регистрация автозапуска (silent режим)...
set EXEPATH=%~dp0HotKeyPaster.exe
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" ^
    /v HotKeyPaster /t REG_SZ /d "\"%EXEPATH%\" --silent" /f > nul
echo    Автозагрузка добавлена.
echo.

echo ==================================================
echo    Готово!  Запускаем HotKeyPaster.exe...
echo ==================================================
echo По умолчанию Ctrl+Alt+Z вставит пустую таблицу.
echo Иконка появится в трее (правая нижняя часть).
echo.

start "" "%EXEPATH%"
timeout /t 2 > nul
pause
