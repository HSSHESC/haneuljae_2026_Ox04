@echo off
chcp 65001 >nul
setlocal
title 한어울 그랑프리 설치
cd /d "%~dp0"

rem 이 파일 하나만 빈 폴더에 넣고 더블클릭하면 다운로드, 설치, 실행을 모두 한다.
rem 이미 끝난 단계는 건너뛰므로, 몇 번을 다시 실행해도 된다.
rem 설치가 끝나면 이 파일 옆에 "게임 실행.bat" 이 생긴다. 다음부터는 그것만 누르면 된다.

rem 저장소 안에서 실행했다면 그 자리를 게임 폴더로 쓴다(다시 받지 않는다).
set "INREPO="
if exist "%~dp0run.py" (set "INREPO=1" & set "GAME=%~dp0.") else (set "GAME=%~dp0haneuljae_2026_Ox04\game")
set "VPY=%GAME%\.venv\Scripts\python.exe"
set "ZIP_URL=https://github.com/HSSHESC/haneuljae_2026_Ox04/archive/refs/heads/main.zip"
set "MODEL_URL=https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"

echo ==========================================================
echo   한어울 그랑프리
echo ==========================================================
echo.

rem ---------- 0. 파이썬 찾기 ----------
set "PY="
py -3 -c "import sys" >nul 2>&1
if not errorlevel 1 (set "PY=py -3" & goto :py_ok)
python -c "import sys" >nul 2>&1
if not errorlevel 1 (set "PY=python" & goto :py_ok)
echo [문제] 파이썬을 찾지 못했습니다.
echo.
echo   곧 열리는 사이트에서 파이썬을 받아 설치한 뒤,
echo   이 파일을 다시 더블클릭하세요.
echo   설치 첫 화면 아래쪽의 "Add python.exe to PATH" 를 꼭 체크하세요.
start "" "https://www.python.org/downloads/"
goto :stop

:py_ok
for /f "delims=" %%v in ('%PY% -c "import sys; print(sys.version.split()[0])"') do echo 파이썬 %%v 확인
echo.

rem ---------- 1. 게임 파일 내려받기 ----------
if exist "%GAME%\run.py" goto :game_ok
echo [1/3] 게임 파일을 내려받는 중...
curl -fL --retry 3 -o "%TEMP%\hgp_game.zip" "%ZIP_URL%"
if errorlevel 1 goto :net_fail
if exist "%~dp0haneuljae_2026_Ox04-main" rd /s /q "%~dp0haneuljae_2026_Ox04-main"
tar -xf "%TEMP%\hgp_game.zip" -C "%~dp0."
if errorlevel 1 goto :unzip_fail
ren "%~dp0haneuljae_2026_Ox04-main" "haneuljae_2026_Ox04"
if errorlevel 1 goto :unzip_fail
del "%TEMP%\hgp_game.zip" >nul 2>&1
:game_ok
rem 다음부터 쓸 실행 파일을 이 파일 옆(찾기 쉬운 곳)에 만든다
if defined INREPO goto :launcher_ok
if exist "%~dp0게임 실행.bat" goto :launcher_ok
> "%~dp0게임 실행.bat" echo @echo off
>>"%~dp0게임 실행.bat" echo chcp 65001 ^>nul
>>"%~dp0게임 실행.bat" echo call "%%~dp0haneuljae_2026_Ox04\game\실행.bat"
:launcher_ok
echo [1/3] 게임 파일 완료
echo.

rem ---------- 2. 프로그램 설치 (게임 폴더 안에만 설치된다) ----------
if exist "%GAME%\.venv\install-ok.txt" goto :pkg_ok
echo [2/3] 필요한 프로그램을 설치하는 중... 몇 분 걸립니다. 창을 닫지 마세요.
if not exist "%VPY%" %PY% -m venv "%GAME%\.venv"
if not exist "%VPY%" goto :pip_fail
"%VPY%" -m pip install --disable-pip-version-check mediapipe==1.2.3 opencv-contrib-python==5.1.0.95
if errorlevel 1 goto :pip_fail
echo ok> "%GAME%\.venv\install-ok.txt"
:pkg_ok
echo [2/3] 프로그램 설치 완료
echo.

rem ---------- 3. 손 인식 모델 ----------
if exist "%GAME%\handsteer\hand_landmarker.task" goto :model_ok
echo [3/3] 손 인식 파일을 내려받는 중...
curl -fL --retry 3 -o "%GAME%\handsteer\hand_landmarker.task" "%MODEL_URL%"
if errorlevel 1 (del "%GAME%\handsteer\hand_landmarker.task" >nul 2>&1 & goto :net_fail)
:model_ok
echo [3/3] 손 인식 파일 완료
echo.

rem ---------- 실행 ----------
if not defined INREPO echo 다음부터는 이 폴더의 "게임 실행.bat" 만 더블클릭하면 됩니다.
echo 게임을 켭니다. 끌 때는 이 창을 닫거나 Ctrl+C 를 누르세요.
echo.
cd /d "%GAME%"
"%VPY%" run.py
goto :stop

rem ---------- 보조 ----------
:net_fail
echo.
echo [문제] 인터넷에서 파일을 받지 못했습니다.
echo   인터넷 연결을 확인한 뒤 이 파일을 다시 더블클릭하세요.
goto :stop

:unzip_fail
echo.
echo [문제] 내려받은 게임 파일의 압축을 풀지 못했습니다.
echo   이 파일을 바탕화면 같은 다른 폴더로 옮긴 뒤 다시 더블클릭해 보세요.
goto :stop

:pip_fail
echo.
echo [문제] 프로그램 설치에 실패했습니다.
echo   인터넷 연결을 확인하고 다시 더블클릭해 보세요.
echo   계속 실패하면 haneuljae_2026_Ox04\game 폴더 안의 .venv 폴더를 지우고 다시 해 보세요.
if exist "%GAME%\.venv\install-ok.txt" del "%GAME%\.venv\install-ok.txt"
goto :stop

:stop
echo.
pause
endlocal
