@echo off
cd /d "%~dp0"
echo Starting PDF Context Splitter Web App on http://localhost:8765 ...
start "" "http://localhost:8765/Index.html"
python -m http.server 8765 --bind 127.0.0.1
