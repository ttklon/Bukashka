@echo off
chcp 65001 > nul
:: Тихий запуск — только трей, без окна
start "" pythonw main.py --silent
