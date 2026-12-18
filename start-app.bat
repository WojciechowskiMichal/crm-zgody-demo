@echo off
title CRM - Zgody - Uruchamianie aplikacji
echo ============================================
echo   CRM - Zgody (Backend + Frontend)
echo ============================================
echo.

cd /d "%~dp0"

if not exist "backend\node_modules" (
  echo [1/4] Instalacja zaleznosci backendu...
  cd backend
  call npm.cmd install
  cd ..
)

if not exist "frontend\node_modules" (
  echo [2/4] Instalacja zaleznosci frontendu...
  cd frontend
  call npm.cmd install
  cd ..
)

echo [3/4] Uruchamianie Backend API (http://localhost:4000)...
start "CRM - Zgody Backend" cmd /k "cd /d ""%~dp0backend"" && npm.cmd run dev"

echo [4/4] Uruchamianie Frontend (http://localhost:5173)...
start "CRM - Zgody Frontend" cmd /k "cd /d ""%~dp0frontend"" && npm.cmd run dev"

echo.
echo Gotowe! Aplikacja otworzy sie pod adresem: http://localhost:5173
echo Domyslne konto Root Admin IT: admin@example.com
pause
