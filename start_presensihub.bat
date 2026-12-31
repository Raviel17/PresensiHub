@echo off
title Menjalankan PresensiHub Multi-Camera System...
echo ===================================================
echo     MEMULAI SISTEM PRESENSIHUB (BACKEND DAN FRONTEND)
echo ===================================================

:: Cek & Jalankan MySQL jika belum aktif
netstat -ano | findstr :3306 >nul
if errorlevel 1 (
    echo [*] Memulai MySQL Server XAMPP...
    start /b "" "C:\xampp\mysql\bin\mysqld.exe" --defaults-file="C:\xampp\mysql\bin\my.ini" --standalone
    ping -n 3 127.0.0.1 >nul
)

echo [1/2] Menyalakan Backend FastAPI (Port 8000)...
start "PresensiHub Backend API" cmd /k "cd /d d:\Skrispi\backend && uvicorn app.main:app --reload --port 8000"

echo [2/2] Menyalakan Frontend React Vite (Port 5173)...
start "PresensiHub Frontend Dashboard" cmd /k "cd /d d:\Skrispi\frontend && npm run dev"

echo.
echo ===================================================
echo   SISTEM BERHASIL DIAKTIFKAN!
echo   Buka Browser Anda di: http://localhost:5173
echo ===================================================
ping -n 4 127.0.0.1 >nul
start http://localhost:5173