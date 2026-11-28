@echo off
cd /d "%~dp0"
title La Bergerie des Collegues - Apercu local

set "NODE_EXE=node"
where node >nul 2>&1
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "NODE_EXE=C:\Program Files\nodejs\node.exe"
  ) else (
    echo [ERREUR] Node.js n'est pas installe pour l'apercu local.
    echo Vous pouvez quand meme publier ces fichiers directement sur GitHub Pages !
    pause
    exit /b 1
  )
)

echo ============================================================
echo   La Bergerie des Collegues - Apercu local (GitHub Pages)
echo ============================================================
echo   Page client     : http://localhost:3000
echo   Espace pilotage : http://localhost:3000/admin.html
echo   Mot de passe (Mode Demo) : fromage2026
echo ============================================================
echo.

start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start "" http://localhost:3000"
"%NODE_EXE%" scripts\dev-server.js
pause
