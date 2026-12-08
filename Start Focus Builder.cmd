@echo off
title Focus Builder
cd /d "%~dp0"
rem Starts the local server and opens Focus Builder in your browser.
rem Keep this window open while you use the app; close it to stop the server.
py serve.py --open
if errorlevel 1 pause
