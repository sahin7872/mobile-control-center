@echo off
echo Opening all 5 Facebook profiles...
call "%~dp0Facebook_1.bat"
timeout /t 1 /nobreak >nul
call "%~dp0Facebook_2.bat"
timeout /t 1 /nobreak >nul
call "%~dp0Facebook_3.bat"
timeout /t 1 /nobreak >nul
call "%~dp0Facebook_4.bat"
timeout /t 1 /nobreak >nul
call "%~dp0Facebook_5.bat"
