@echo off
chcp 65001 >nul
title 리더보드 자동저장 (이 창을 닫으면 꺼집니다)
cd /d "%~dp0"
echo 리더보드 기록을 이 컴퓨터에 저장합니다. 이 창을 닫으면 꺼집니다.
py -3 -u sync.py
pause
