@echo off
rem Sets up CleanCity the first time, then starts it. Needs Python 3.10+ and Node.js 20.9+.
cd /d "%~dp0backend"
if not exist .venv python -m venv .venv || goto fail
if not exist .env copy .env.example .env >nul
.venv\Scripts\python -m pip install -q -r requirements.txt || goto fail
.venv\Scripts\python seed.py --demo || goto fail
start "CleanCity backend" .venv\Scripts\python app.py
cd /d "%~dp0frontend"
if not exist node_modules call npm install || goto fail
start "" http://localhost:3000
call npm run dev
goto :eof
:fail
echo.
echo Setup stopped. Read the message above.
pause
