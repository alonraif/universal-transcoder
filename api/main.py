from fastapi import WebSocket, WebSocketDisconnect, FastAPI, HTTPException
import asyncio, json
import redis
from pydantic import BaseModel, Field
from rq import Queue
import os
import uuid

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
