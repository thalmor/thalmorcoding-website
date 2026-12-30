@echo off
title ThalmorCoding - Descargador Local MP3 y MP4 (YouTube, Instagram, TikTok, Facebook)
cd /d "%~dp0"
echo Iniciando motor local MP3 / MP4 en http://127.0.0.1:8788 ...
start "" "http://127.0.0.1:8788/youtube-mp3.html"
"C:\Users\thalm\AppData\Local\Programs\Python\Python312\python.exe" yt_mp3_server.py
