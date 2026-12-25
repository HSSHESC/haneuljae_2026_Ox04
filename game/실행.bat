@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem 배포판에 같이 넣은 python 폴더가 있으면 그것을 쓴다(설치 없이 실행). 없으면 설치.bat 이 만든 .venv, 그것도 없으면 PC의 파이썬.
if exist "python\python.exe" (
    "python\python.exe" run.py
) else if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" run.py
) else (
    python run.py
)
pause
