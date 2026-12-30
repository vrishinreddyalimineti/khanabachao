@echo off
title ShelfLife AI Launcher
echo Starting ShelfLife AI Backend (FastAPI on http://127.0.0.1:8000)...
start "ShelfLife AI Backend" cmd /k "cd /d ""%~dp0backend"" && .venv\Scripts\uvicorn app.main:app --reload --port 8000"
timeout /t 2 /nobreak >nul
echo Starting ShelfLife AI Frontend (React Vite on http://localhost:5173)...
start "ShelfLife AI Frontend" cmd /k "cd /d ""%~dp0frontend"" && npm run dev"
echo.
echo ShelfLife AI is launching! Open http://localhost:5173 in your browser.
pause
