@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" goto install
py -3.12 -m venv .venv
if errorlevel 1 py -3.13 -m venv .venv
if errorlevel 1 goto failed
:install
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto failed
if not exist "web\dist\index.html" (
  pushd web
  call npm ci
  if errorlevel 1 goto failed
  call npm run build
  if errorlevel 1 goto failed
  popd
)
echo Once startup completes, open http://127.0.0.1:8000
".venv\Scripts\python.exe" -m uvicorn api.main:app --host 127.0.0.1 --port 8000
if errorlevel 1 goto failed
exit /b
:failed
echo Check the error above. Use Python 3.12 or 3.13 with the Windows py launcher.
pause
exit /b 1
