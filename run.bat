@echo off
title SATARK Launcher
echo ============================================================
echo   SATARK - Starting All Services
echo ============================================================
echo.

cd /d "%~dp0"

echo [1/3] Starting FastAPI Backend on port 8000...
start "SATARK Backend (Port 8000)" cmd /k "backend\venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload"

ping 127.0.0.1 -n 3 >nul

echo [2/3] Starting Teacher Portal on port 5174...
start "SATARK Teacher Portal (Port 5174)" cmd /k "npm run dev:teacher"

echo [3/3] Starting Student Portal on port 5173...
start "SATARK Student Portal (Port 5173)" cmd /k "npm run dev:student"

ping 127.0.0.1 -n 4 >nul

echo.
echo ============================================================
echo   SATARK Services Running:
echo   - Student Portal:  http://localhost:5173
echo   - Teacher Portal:  http://localhost:5174
echo   - Backend API:     http://localhost:8000
echo   - API Docs:        http://localhost:8000/docs
echo.
echo   LAN Access (Same Wi-Fi Network):
echo   - Student Portal:  http://172.20.10.2:5173
echo   - Teacher Portal:  http://172.20.10.2:5174
echo ============================================================
echo Opening browser...
start http://localhost:5174
start http://localhost:5173
