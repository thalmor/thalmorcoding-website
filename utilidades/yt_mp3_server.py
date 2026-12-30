import os
import re
import sys
import json
import uuid
import shutil
import threading
import subprocess
from pathlib import Path
from urllib.parse import urlparse, parse_qs, quote
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

PORT = 8788
BASE_DIR = Path(__file__).resolve().parent
DOWNLOADS_DIR = Path.home() / "Downloads"
TEMP_DIR = BASE_DIR / ".tmp_mp3"
TEMP_DIR.mkdir(exist_ok=True)


def get_ffmpeg_path():
    which_ff = shutil.which("ffmpeg")
    if which_ff:
        return which_ff
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


FFMPEG_EXE = get_ffmpeg_path()

JOBS = {}
JOBS_LOCK = threading.Lock()


def is_valid_http_url(url: str) -> bool:
    if not url or not isinstance(url, str):
        return False
    parsed = urlparse(url.strip())
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def detect_platform(url: str, extractor: str = "") -> str:
    u = (url or "").lower()
    ex = (extractor or "").lower()
    if any(k in u for k in ("youtube.com", "youtu.be", "music.youtube.com")) or "youtube" in ex:
        return "YouTube"
    if any(k in u for k in ("instagram.com", "instagr.am")) or "instagram" in ex:
        return "Instagram"
    if "tiktok.com" in u or "tiktok" in ex:
        return "TikTok"
    if any(k in u for k in ("facebook.com", "fb.watch", "fb.com")) or "facebook" in ex:
        return "Facebook"
    if any(k in u for k in ("twitter.com", "x.com")) or ex in ("twitter", "x"):
        return "X / Twitter"
    return "Web"


def sanitize_filename(name: str, fallback: str = "descarga") -> str:
    cleaned = re.sub(r'[\\/*?:"<>|\r\n\t]+', "", name or fallback)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    return cleaned[:140] or fallback


def format_quality_label(mode: str, quality: str) -> str:
    if mode == "mp4":
        q = quality.lower().replace("p", "")
        if q in ("best", "max", ""):
            return "Mejor disponible (MP4)"
        return f"{q}p MP4"
    return f"{quality} kbps MP3"


def extract_info(url: str):
    if not is_valid_http_url(url):
        raise ValueError("Ingresá una URL válida que comience con http:// o https://")
    import yt_dlp
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "extract_flat": False,
    }
    if FFMPEG_EXE:
        ydl_opts["ffmpeg_location"] = FFMPEG_EXE
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)
        if info.get("_type") == "playlist" and info.get("entries"):
            entries = [e for e in info["entries"] if e]
            if entries:
                info = entries[0]
        platform = detect_platform(url, info.get("extractor_key") or info.get("extractor") or "")
        vid_id = info.get("id") or ""
        thumb = info.get("thumbnail") or ""
        if not thumb and platform == "YouTube" and vid_id:
            thumb = f"https://i.ytimg.com/vi/{vid_id}/hqdefault.jpg"
        default_title = f"Video de {platform}" if platform != "Web" else "Contenido multimedia"
        return {
            "id": vid_id,
            "title": info.get("title") or info.get("description") or default_title,
            "uploader": info.get("uploader") or info.get("channel") or info.get("creator") or "",
            "duration": info.get("duration") or 0,
            "thumbnail": thumb,
            "platform": platform,
            "webpage_url": info.get("webpage_url") or url,
        }


def run_conversion(
    job_id: str,
    url: str,
    mode: str,
    quality: str,
    start_time: str,
    end_time: str,
    save_to_downloads: bool,
):
    import yt_dlp

    mode = "mp4" if str(mode).lower() == "mp4" else "mp3"
    platform = detect_platform(url)
    quality_label = format_quality_label(mode, quality)

    try:
        with JOBS_LOCK:
            JOBS[job_id]["status"] = "fetching"
            JOBS[job_id]["progress"] = 6
            JOBS[job_id]["message"] = f"Conectando con {platform}…"

        job_folder = TEMP_DIR / job_id
        job_folder.mkdir(parents=True, exist_ok=True)

        def progress_hook(d):
            if d.get("status") == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                downloaded = d.get("downloaded_bytes") or 0
                pct = int((downloaded / total) * 70) + 10 if total > 0 else 45
                label_tipo = "video" if mode == "mp4" else "audio"
                with JOBS_LOCK:
                    JOBS[job_id]["status"] = "downloading"
                    JOBS[job_id]["progress"] = min(pct, 82)
                    JOBS[job_id]["message"] = f"Descargando {label_tipo} de {platform} ({pct}%)…"
            elif d.get("status") == "finished":
                with JOBS_LOCK:
                    JOBS[job_id]["status"] = "converting"
                    JOBS[job_id]["progress"] = 86
                    if mode == "mp4":
                        JOBS[job_id]["message"] = f"Procesando contenedor MP4 ({quality_label})…"
                    else:
                        JOBS[job_id]["message"] = f"Convirtiendo a MP3 ({quality} kbps)…"

        outtmpl = str(job_folder / "source_%(id)s.%(ext)s")

        if mode == "mp4":
            q_clean = quality.lower().replace("p", "").strip()
            if q_clean in ("1080", "720", "480"):
                h = int(q_clean)
                fmt = (
                    f"bv*[height<={h}][ext=mp4]+ba[ext=m4a]/"
                    f"bv*[height<={h}]+ba/"
                    f"b[height<={h}][ext=mp4]/"
                    f"b[height<={h}]/"
                    f"bv*+ba/b"
                )
            else:
                fmt = "bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b[ext=mp4]/b"

            ydl_opts = {
                "format": fmt,
                "format_sort": ["vcodec:h264", "acodec:m4a", "ext:mp4:m4a"],
                "merge_output_format": "mp4",
                "outtmpl": outtmpl,
                "noplaylist": True,
                "quiet": True,
                "no_warnings": True,
                "progress_hooks": [progress_hook],
            }
        else:
            ydl_opts = {
                "format": "bestaudio/best",
                "outtmpl": outtmpl,
                "noplaylist": True,
                "quiet": True,
                "no_warnings": True,
                "progress_hooks": [progress_hook],
            }

        if FFMPEG_EXE:
            ydl_opts["ffmpeg_location"] = FFMPEG_EXE

        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)
            if info.get("_type") == "playlist" and info.get("entries"):
                entries = [e for e in info["entries"] if e]
                if entries:
                    info = entries[0]

            platform = detect_platform(url, info.get("extractor_key") or info.get("extractor") or "")
            downloaded_file = Path(ydl.prepare_filename(info))
            if not downloaded_file.exists():
                mp4_cand = downloaded_file.with_suffix(".mp4")
                if mp4_cand.exists():
                    downloaded_file = mp4_cand
                else:
                    files = [p for p in job_folder.glob("*") if p.is_file() and not p.name.endswith(".part")]
                    if not files:
                        raise RuntimeError("No se encontró el archivo descargado.")
                    downloaded_file = max(files, key=lambda p: p.stat().st_size)

        raw_title = info.get("title") or info.get("description") or f"{platform}_{info.get('id') or 'media'}"
        safe_title = sanitize_filename(raw_title, fallback="video" if mode == "mp4" else "audio")
        ext = "mp4" if mode == "mp4" else "mp3"
        final_filename = f"{safe_title}.{ext}"
        final_path = job_folder / final_filename

        has_trim = bool((start_time and start_time.strip()) or (end_time and end_time.strip()))

        if mode == "mp3":
            if not FFMPEG_EXE:
                raise RuntimeError("No se encontró FFmpeg para convertir a MP3.")
            cmd = [FFMPEG_EXE, "-y"]
            if start_time and start_time.strip():
                cmd += ["-ss", start_time.strip()]
            if end_time and end_time.strip():
                cmd += ["-to", end_time.strip()]
            cmd += [
                "-i", str(downloaded_file),
                "-vn",
                "-acodec", "libmp3lame",
                "-ab", f"{quality}k",
                "-ar", "44100",
                "-metadata", f"title={raw_title[:120]}",
                "-metadata", f"artist={(info.get('uploader') or info.get('channel') or '')[:120]}",
                str(final_path),
            ]
            proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            if proc.returncode != 0 or not final_path.exists():
                raise RuntimeError(f"Error en FFmpeg (MP3): {proc.stderr[-300:] if proc.stderr else 'desconocido'}")
        else:
            # Modo MP4
            if has_trim or downloaded_file.suffix.lower() != ".mp4":
                if not FFMPEG_EXE:
                    raise RuntimeError("No se encontró FFmpeg para procesar el video MP4.")
                with JOBS_LOCK:
                    JOBS[job_id]["status"] = "converting"
                    JOBS[job_id]["progress"] = 90
                    JOBS[job_id]["message"] = (
                        "Recortando y empaquetando video MP4…" if has_trim else "Empaquetando video en MP4…"
                    )
                temp_out = job_folder / f"final_{uuid.uuid4().hex[:6]}.mp4"
                cmd = [FFMPEG_EXE, "-y"]
                if start_time and start_time.strip():
                    cmd += ["-ss", start_time.strip()]
                if end_time and end_time.strip():
                    cmd += ["-to", end_time.strip()]
                cmd += ["-i", str(downloaded_file)]
                if has_trim:
                    cmd += [
                        "-c:v", "libx264",
                        "-preset", "veryfast",
                        "-crf", "22",
                        "-c:a", "aac",
                        "-b:a", "192k",
                        "-movflags", "+faststart",
                        str(temp_out),
                    ]
                else:
                    cmd += [
                        "-c:v", "copy",
                        "-c:a", "aac",
                        "-movflags", "+faststart",
                        str(temp_out),
                    ]
                proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                if proc.returncode != 0 or not temp_out.exists():
                    # Fallback con recodificación compatible H.264 + AAC
                    cmd_fallback = [FFMPEG_EXE, "-y"]
                    if start_time and start_time.strip():
                        cmd_fallback += ["-ss", start_time.strip()]
                    if end_time and end_time.strip():
                        cmd_fallback += ["-to", end_time.strip()]
                    cmd_fallback += [
                        "-i", str(downloaded_file),
                        "-c:v", "libx264",
                        "-preset", "veryfast",
                        "-crf", "22",
                        "-c:a", "aac",
                        "-b:a", "192k",
                        "-movflags", "+faststart",
                        str(temp_out),
                    ]
                    proc2 = subprocess.run(cmd_fallback, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                    if proc2.returncode != 0 or not temp_out.exists():
                        raise RuntimeError(
                            f"Error en FFmpeg (MP4): {proc2.stderr[-300:] if proc2.stderr else 'desconocido'}"
                        )
                if final_path.exists():
                    final_path.unlink()
                shutil.move(str(temp_out), str(final_path))
            else:
                if downloaded_file != final_path:
                    if final_path.exists():
                        final_path.unlink()
                    shutil.move(str(downloaded_file), str(final_path))

        try:
            if downloaded_file.exists() and downloaded_file != final_path:
                downloaded_file.unlink()
        except Exception:
            pass

        saved_copy = None
        if save_to_downloads and DOWNLOADS_DIR.exists():
            dest = DOWNLOADS_DIR / final_filename
            counter = 1
            while dest.exists():
                dest = DOWNLOADS_DIR / f"{safe_title} ({counter}).{ext}"
                counter += 1
            shutil.copy2(final_path, dest)
            saved_copy = str(dest)

        size_bytes = final_path.stat().st_size
        vid_id = info.get("id") or ""
        thumb = info.get("thumbnail") or ""
        if not thumb and platform == "YouTube" and vid_id:
            thumb = f"https://i.ytimg.com/vi/{vid_id}/hqdefault.jpg"

        with JOBS_LOCK:
            JOBS[job_id].update({
                "status": "done",
                "progress": 100,
                "message": "¡Video MP4 listo!" if mode == "mp4" else "¡Audio MP3 listo!",
                "mode": mode,
                "ext": ext,
                "platform": platform,
                "quality": quality,
                "quality_label": quality_label,
                "title": raw_title,
                "uploader": info.get("uploader") or info.get("channel") or info.get("creator") or "",
                "duration": info.get("duration") or 0,
                "thumbnail": thumb,
                "filename": final_filename,
                "file_path": str(final_path),
                "saved_to": saved_copy,
                "size_bytes": size_bytes,
                "filesize": size_bytes,
                "download_url": f"http://127.0.0.1:{PORT}/api/download?job_id={job_id}",
            })
    except Exception as exc:
        with JOBS_LOCK:
            JOBS[job_id]["status"] = "error"
            JOBS[job_id]["message"] = str(exc)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def log_message(self, format, *args):
        pass

    def send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_cors_headers()
        self.end_headers()

    def send_json(self, data: dict, status: int = 200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)

        if parsed.path in ("/", ""):
            self.path = "/youtube-mp3.html"
            return super().do_GET()

        if parsed.path == "/api/status":
            return self.send_json({
                "ok": True,
                "service": "ThalmorCoding Descargador Multimedia Local (MP3 / MP4)",
                "port": PORT,
                "ffmpeg": bool(FFMPEG_EXE),
                "modes": ["mp3", "mp4"],
                "platforms": ["YouTube", "Instagram", "TikTok", "Facebook", "X / Twitter", "Web"],
                "downloads_dir": str(DOWNLOADS_DIR),
            })

        if parsed.path == "/api/info":
            url = (qs.get("url") or [""])[0].strip()
            if not is_valid_http_url(url):
                return self.send_json({"ok": False, "error": "Ingresá una URL válida (http:// o https://)"}, 400)
            try:
                info = extract_info(url)
                return self.send_json({"ok": True, "info": info})
            except Exception as exc:
                return self.send_json({"ok": False, "error": str(exc)}, 500)

        if parsed.path == "/api/convert":
            url = (qs.get("url") or [""])[0].strip()
            if not is_valid_http_url(url):
                return self.send_json(
                    {"ok": False, "error": "Ingresá un link válido (YouTube, Instagram, TikTok, Facebook, etc.)"},
                    400,
                )

            raw_mode = (qs.get("mode") or qs.get("format") or ["mp3"])[0].strip().lower()
            mode = "mp4" if raw_mode == "mp4" else "mp3"

            quality = (qs.get("quality") or [("best" if mode == "mp4" else "320")])[0].strip().lower()
            if mode == "mp3":
                if quality not in ("128", "192", "320"):
                    quality = "320"
            else:
                q_norm = quality.replace("p", "")
                if q_norm not in ("best", "1080", "720", "480"):
                    quality = "best"
                else:
                    quality = q_norm

            start_time = (qs.get("start") or [""])[0].strip()
            end_time = (qs.get("end") or [""])[0].strip()
            save_dl = (qs.get("save") or ["1"])[0].strip() == "1"

            platform = detect_platform(url)
            quality_label = format_quality_label(mode, quality)

            job_id = uuid.uuid4().hex[:12]
            with JOBS_LOCK:
                JOBS[job_id] = {
                    "job_id": job_id,
                    "url": url,
                    "mode": mode,
                    "ext": mode,
                    "platform": platform,
                    "quality": quality,
                    "quality_label": quality_label,
                    "status": "queued",
                    "progress": 0,
                    "message": "En cola…",
                }
            t = threading.Thread(
                target=run_conversion,
                args=(job_id, url, mode, quality, start_time, end_time, save_dl),
                daemon=True,
            )
            t.start()
            return self.send_json({
                "ok": True,
                "job_id": job_id,
                "mode": mode,
                "platform": platform,
                "quality_label": quality_label,
            })

        if parsed.path == "/api/job":
            job_id = (qs.get("job_id") or [""])[0].strip()
            with JOBS_LOCK:
                job = JOBS.get(job_id)
                if not job:
                    return self.send_json({"ok": False, "error": "Trabajo no encontrado"}, 404)
                return self.send_json({"ok": True, "job": dict(job)})

        if parsed.path == "/api/download":
            job_id = (qs.get("job_id") or [""])[0].strip()
            with JOBS_LOCK:
                job = JOBS.get(job_id)
            if not job or job.get("status") != "done":
                return self.send_json({"ok": False, "error": "Archivo no disponible"}, 404)
            file_path = Path(job["file_path"])
            if not file_path.exists():
                return self.send_json({"ok": False, "error": "El archivo ya no existe en disco"}, 404)

            filename = job["filename"]
            ext = (job.get("ext") or file_path.suffix.lstrip(".")).lower()
            content_type = "video/mp4" if ext == "mp4" else "audio/mpeg"
            file_size = file_path.stat().st_size

            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(file_size))
            default_ascii = "video.mp4" if ext == "mp4" else "audio.mp3"
            ascii_name = filename.encode("ascii", "ignore").decode("ascii") or default_ascii
            self.send_header(
                "Content-Disposition",
                f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}",
            )
            self.end_headers()
            with open(file_path, "rb") as f:
                shutil.copyfileobj(f, self.wfile, length=65536)
            return

        return super().do_GET()


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Servidor Multimedia Local (MP3 / MP4) activo en http://127.0.0.1:{PORT}")
    server.serve_forever()
