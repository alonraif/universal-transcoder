from fastapi import WebSocket, WebSocketDisconnect, FastAPI, HTTPException, Body
import asyncio, json
import redis
from pydantic import BaseModel, Field
from rq import Queue
import os
import uuid, json


API_PORT = int(os.getenv("API_PORT", "8080"))
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

r = redis.from_url(REDIS_URL)
q = Queue("media", connection=r)
app = FastAPI(title="Universal Transcoder API", version="0.1.0")

class InputSpec(BaseModel):
    type: str
    uri: str
    options: dict = Field(default_factory=dict)

class OutputSpec(BaseModel):
    type: str
    uri: str | None = None
    protocol: str | None = None
    container: dict | None = None
    encoding: dict | None = None

class Policy(BaseModel):
    copy_if_compatible: bool = True
    max_retries: int = 3
    retry_backoff: str = "exp"

class JobCreate(BaseModel):
    kind: str
    name: str | None = None
    inputs: list[InputSpec]
    outputs: list[OutputSpec] = Field(default_factory=list)
    policy: Policy = Policy()
    metadata: dict = Field(default_factory=dict)

class Preset(BaseModel):
    id: str
    name: str
    summary: str | None = None
    encoding: dict | None = None

class Destination(BaseModel):
    id: str
    name: str
    uri: str
    kind: str | None = None

class WatchFolder(BaseModel):
    id: str
    path: str
    recursive: bool = True
    include_pattern: str | None = None
    exclude_pattern: str | None = None
    rule_preset_id: str | None = None
    enabled: bool = True


def _rget(key: str, default):
    v = r.get(key)
    return json.loads(v) if v else default

def _rset(key: str, value):
    r.set(key, json.dumps(value))


@app.get("/health")
def health(): return {"ok": True}

@app.post("/v1/jobs")
def create_job(job: JobCreate):
    job_id = str(uuid.uuid4())
    # Enqueue to worker; function name matches worker.main.execute_job
    q.enqueue("worker.main.execute_job", {"id": job_id, **job.model_dump()})
    return {"id": job_id, "status": "QUEUED", **job.model_dump()}

@app.get("/v1/jobs")
def list_jobs(limit: int = 50):
    # Minimal stub list for now; real impl will read DB
    return {"items": []}

# ------- Presets -------
@app.get("/v1/presets")
def list_presets():
    return {"items": _rget("presets", [])}

@app.post("/v1/presets")
def create_preset(p: Preset):
    items = _rget("presets", [])
    items.append(p.model_dump())
    _rset("presets", items)
    return {"ok": True, "id": p.id}

# ------- Destinations -------
@app.get("/v1/destinations")
def list_dests():
    return {"items": _rget("destinations", [])}

@app.post("/v1/destinations")
def create_dest(d: Destination):
    items = _rget("destinations", [])
    items.append(d.model_dump())
    _rset("destinations", items)
    return {"ok": True, "id": d.id}

# ------- Watchfolders -------
@app.get("/v1/watchfolders")
def list_wf():
    return {"items": _rget("watchfolders", [])}

@app.post("/v1/watchfolders")
def create_wf(w: WatchFolder):
    items = _rget("watchfolders", [])
    items.append(w.model_dump())
    _rset("watchfolders", items)
    return {"ok": True, "id": w.id}

@app.post("/v1/watchfolders/{wf_id}")
def update_wf(wf_id: str, payload: dict = Body(...)):
    items = _rget("watchfolders", [])
    for it in items:
        if it["id"] == wf_id:
            it.update(payload)
            break
    _rset("watchfolders", items)
    return {"ok": True}

# ------- Analysis (ffprobe via worker queue or sync call) -------
@app.post("/v1/analysis")
def analysis(payload: dict = Body(...)):
    uri = payload.get("uri")
    if not uri:
        return {"ok": False, "error": "uri required"}
    # simplest: enqueue a job so progress works too
    job_id = str(uuid.uuid4())
    q.enqueue("worker.main.execute_job", {"id": job_id, "kind": "analyze", "inputs": [{"type": "file", "uri": uri}]}, job_id=job_id)
    return {"id": job_id, "ok": True}

@app.websocket("/ws/jobs/{job_id}")
async def ws_job_progress(websocket: WebSocket, job_id: str):
    await websocket.accept()
    pubsub = r.pubsub(ignore_subscribe_messages=True)
    channel = f"progress:{job_id}"
    pubsub.subscribe(channel)
    try:
        # Poll in a thread to avoid blocking the event loop
        while True:
            msg = await asyncio.to_thread(pubsub.get_message, timeout=1.0)
            if msg and msg.get("type") == "message":
                data = msg["data"]
                if isinstance(data, bytes):
                    data = data.decode("utf-8", errors="ignore")
                await websocket.send_text(data)
            await asyncio.sleep(0.05)
    except WebSocketDisconnect:
        pass
    finally:
        try:
            pubsub.unsubscribe(channel)
            pubsub.close()
        except Exception:
            pass


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("api.main:app", host="0.0.0.0", port=API_PORT, reload=False)
