@echo off
setlocal
cd /d "%~dp0"
set "RELEASE_DIR=%~dp0release"
set "EXE_OLD=ITADOBRAS LASER Setup 1.0.0.exe"
set "BLOCKMAP_OLD=ITADOBRAS LASER Setup 1.0.0.exe.blockmap"
set "EXE_NEW=ITADOBRAS-LASER-Setup-1.0.0.exe"
set "BLOCKMAP_NEW=ITADOBRAS-LASER-Setup-1.0.0.exe.blockmap"

echo ==============================================
echo   Enviar ITADOBRAS LASER 1.0.0 ao GitHub
echo ==============================================
echo.

where gh >nul 2>nul
if errorlevel 1 goto no_gh

gh auth status >nul 2>nul
if errorlevel 1 goto no_auth

if not exist "%RELEASE_DIR%\latest.yml" goto no_yaml

if exist "%RELEASE_DIR%\%EXE_OLD%" ren "%RELEASE_DIR%\%EXE_OLD%" "%EXE_NEW%"
if errorlevel 1 goto rename_error

if exist "%RELEASE_DIR%\%BLOCKMAP_OLD%" ren "%RELEASE_DIR%\%BLOCKMAP_OLD%" "%BLOCKMAP_NEW%"
if errorlevel 1 goto rename_error

if not exist "%RELEASE_DIR%\%EXE_NEW%" goto no_exe
if not exist "%RELEASE_DIR%\%BLOCKMAP_NEW%" goto no_blockmap

echo Arquivos encontrados e nomes conferidos.
echo.
echo Repositorio: nttfound/itadobras-laser
echo Tag: v1.0.0
echo.
choice /C SN /M "Enviar os tres arquivos para uma Release em rascunho"
if errorlevel 2 goto cancelled

gh release create v1.0.0 "%RELEASE_DIR%\%EXE_NEW%" "%RELEASE_DIR%\%BLOCKMAP_NEW%" "%RELEASE_DIR%\latest.yml" --repo nttfound/itadobras-laser --title "ITADOBRAS LASER 1.0.0" --notes "Primeira versao estavel do ITADOBRAS LASER." --draft
if errorlevel 1 goto upload_error

echo.
echo SUCESSO: arquivos enviados para uma Release em rascunho.
echo Confira em https://github.com/nttfound/itadobras-laser/releases
echo A Release ainda nao foi publicada.
goto finish

:no_gh
echo ERRO: GitHub CLI nao encontrado no PATH.
goto finish_error

:no_auth
echo ERRO: GitHub CLI nao esta autenticado. Execute gh auth login.
goto finish_error

:no_yaml
echo ERRO: release\latest.yml nao encontrado.
goto finish_error

:rename_error
echo ERRO ao renomear os arquivos.
goto finish_error

:no_exe
echo ERRO: instalador nao encontrado na pasta release.
goto finish_error

:no_blockmap
echo ERRO: blockmap nao encontrado na pasta release.
goto finish_error

:upload_error
echo ERRO: o GitHub nao conseguiu criar a Release.
echo Confira se a tag v1.0.0 ja existe antes de tentar novamente.
goto finish_error

:cancelled
echo Operacao cancelada. Nenhum upload foi iniciado.
goto finish

:finish_error
echo.
echo Operacao nao concluida.
set "EXIT_CODE=1"
goto end

:finish
echo.
set "EXIT_CODE=0"
:end
pause
exit /b %EXIT_CODE%
