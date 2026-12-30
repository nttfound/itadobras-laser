```bat
@echo off
chcp 65001 >nul
title ITADOBRAS LASER - Enviar para GitHub
color 0B

cd /d "%~dp0"

echo.
echo ==========================================
echo       ITADOBRAS LASER - GITHUB
echo ==========================================
echo.

echo [1/5] Verificando alteracoes...
git status

echo.
echo [2/5] Adicionando arquivos...
git add -A
if errorlevel 1 goto erro

echo.
echo [3/5] Criando commit...
git diff --cached --quiet
if not errorlevel 1 (
    echo Nenhuma alteracao pendente para enviar.
    pause
    exit /b 0
)

git commit -m "Atualiza notificacoes e auditoria da Migration 07"
if errorlevel 1 goto erro

echo.
echo [4/5] Enviando para GitHub...
git push origin main
if errorlevel 1 goto erro

echo.
echo [5/5] Envio concluido!
echo.
echo Alteracoes enviadas para:
echo https://github.com/nttfound/itadobras-laser
echo.
pause
exit /b 0

:erro
echo.
echo ERRO: Nao foi possivel concluir o envio.
echo Verifique a mensagem apresentada acima.
echo.
pause
exit /b 1
```