import os, subprocess, json, time
from typing import Any, Dict, Tuple
import redis

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")
r = redis.from_url(REDIS_URL)

VIDEO_OK = {
    "mp4":      {"video": {"h264","hevc","av1"},               "audio": {"aac","mp3"}},
    "mov":      {"video": {"h264","hevc"},                     "audio": {"aac","pcm_s16le","pcm_s24le"}},
    "matroska": {"video": {"h264","hevc","av1","mpeg2video"},  "audio": {"aac","ac3","eac3","opus","vorbis","mp3"}},
    "flv":      {"video": {"h264"},                            "audio": {"aac","mp3"}},
    "mpegts":   {"video": {"h264","hevc","mpeg2video"},        "audio": {"aac","ac3","mp2","mp3"}},
}

def ffprobe(uri: str) -> Dict[str, Any]:
    cmd = ["ffprobe","-v","error","-show_streams","-show_format","-print_format","json",uri]
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(p.stderr[:400])
    return json.loads(p.stdout)

def infer_container_from_uri(uri: str) -> str:
    ext = uri.rsplit(".", 1)[-1].lower() if "." in uri else ""
    return {
        "mp4":"mp4","m4v":"mp4","mov":"mov","mkv":"matroska","mk3d":"matroska",
        "ts":"mpegts","m2ts":"mpegts","flv":"flv"
    }.get(ext, "mp4")

def container_supports(container: str, video: str|None, audio: str|None) -> Tuple[bool,bool]:
    ok = VIDEO_OK.get(container, {"video": set(), "audio": set()})
    v_ok = (video in ok["video"]) if video else False
    a_ok = (audio in ok["audio"]) if audio else True  # allow no-audio
    return v_ok, a_ok

def publish_progress(job_id: str, payload: Dict[str, Any]):
    channel = f"progress:{job_id}"
    r.publish(channel, json.dumps(payload))

def build_ffmpeg_cmd(
    inp: str,
    out_uri: str,
    container: str,
    encoding: Dict[str,Any] | None,
    policy: Dict[str,Any],
    probe: Dict[str,Any]
) -> list[str]:
    vcodec = next((s.get("codec_name") for s in probe.get("streams",[]) if s.get("codec_type")=="video"), None)
    acodec = next((s.get("codec_name") for s in probe.get("streams",[]) if s.get("codec_type")=="audio"), None)

    allow_copy = policy.get("copy_if_compatible", True) and not (encoding and (encoding.get("video") or encoding.get("audio")))
    copy_v, copy_a = container_supports(container, vcodec, acodec) if allow_copy else (False, False)

    cmd = ["ffmpeg","-hide_banner","-y","-i", inp]

    # Video
    if copy_v:
        cmd += ["-c:v","copy"]
    else:
        v = (encoding or {}).get("video", {})
        cmd += ["-c:v", v.get("codec","libx264")]
        if "crf" in v:      cmd += ["-crf", str(v["crf"])]
        if "bitrate" in v:  cmd += ["-b:v", str(v["bitrate"])]
        if "preset" in v:   cmd += ["-preset", v["preset"]]
        if "pix_fmt" in v:  cmd += ["-pix_fmt", v["pix_fmt"]]

    # Audio
    if copy_a:
        cmd += ["-c:a","copy"]
    else:
        a = (encoding or {}).get("audio", {})
        cmd += ["-c:a", a.get("codec","aac")]
        if "bitrate" in a:      cmd += ["-b:a", str(a["bitrate"])]
        if "channels" in a:     cmd += ["-ac", str(a["channels"])]
        if "sample_rate" in a:  cmd += ["-ar", str(a["sample_rate"])]

    if container in {"mp4","mov"}:
        cmd += ["-movflags","+faststart"]

    # IMPORTANT: -progress pipe:2 before the output so we can parse progress
    cmd += ["-progress","pipe:2","-nostats", out_uri]
    return cmd

def run_ffmpeg_with_progress(cmd: list[str], job_id: str, duration_sec: float | None) -> int:
    print("[worker] run:", " ".join(cmd))
    p = subprocess.Popen(cmd, stderr=subprocess.PIPE, text=True, bufsize=1)
    last_emit = 0.0
    out_time_ms = 0
    speed_val = 0.0

    try:
        for line in p.stderr:
            if "=" not in line:
                continue
            k, v = line.strip().split("=", 1)
            if k == "out_time_ms":
                try:
                    out_time_ms = int(v)
                except:  # noqa: E722
                    pass
            elif k == "speed":
                # values like "2.45x" or "N/A"
                try:
                    speed_val = float(v.rstrip("x")) if v.endswith("x") else float(v)
                except:  # noqa: E722
                    speed_val = 0.0

            now = time.time()
            if now - last_emit >= 0.5:
                pct = None
                eta_sec = None
                out_sec = out_time_ms / 1_000_000.0
                if duration_sec and duration_sec > 0:
                    pct = max(0.0, min(100.0, (out_sec / duration_sec) * 100.0))
                    if speed_val and speed_val > 0:
                        remaining = max(0.0, duration_sec - out_sec)
                        eta_sec = remaining / speed_val
                publish_progress(job_id, {
                    "status": "RUNNING",
                    "pct": round(pct, 2) if pct is not None else None,
                    "out_sec": round(out_sec, 3),
                    "speed": f"{speed_val:.2f}x" if speed_val else None,
                    "eta_sec": round(eta_sec, 1) if eta_sec is not None else None
                })
                last_emit = now

        rc = p.wait()
        # final message
        publish_progress(job_id, {
            "status": "SUCCEEDED" if rc == 0 else "FAILED",
            "pct": 100.0 if rc == 0 and duration_sec else None
        })
        return rc
    finally:
        if p and p.poll() is None:
            p.terminate()

def execute_job(job_spec: Dict[str, Any]) -> Dict[str, Any]:
    job_id = job_spec.get("id", "unknown")
    kind = job_spec.get("kind")

    if kind == "analyze":
        uri = job_spec["inputs"][0]["uri"]
        report = ffprobe(uri)
        publish_progress(job_id, {"status":"SUCCEEDED","pct":100.0})
        print("[worker] analysis ok:", uri)
        return {"ok": True, "probe": report}

    if kind == "file2file":
        inp = job_spec["inputs"][0]["uri"]
        out_spec = job_spec["outputs"][0]
        out_uri = out_spec["uri"]
        container = (out_spec.get("container") or {}).get("format") or infer_container_from_uri(out_uri)
        encoding  = out_spec.get("encoding") or {}
        policy    = job_spec.get("policy", {})

        probe = ffprobe(inp)
        duration_str = (probe.get("format") or {}).get("duration")
        duration_sec = float(duration_str) if duration_str else None

        cmd = build_ffmpeg_cmd(inp, out_uri, container, encoding, policy, probe)
        rc = run_ffmpeg_with_progress(cmd, job_id, duration_sec)
        if rc != 0:
            raise RuntimeError(f"ffmpeg failed rc={rc}")
        print("[worker] file2file done ->", out_uri)
        return {"ok": True, "out": out_uri}

    print("[worker] noop kind:", kind)
    publish_progress(job_id, {"status":"SUCCEEDED","pct":100.0})
    return {"ok": True}
