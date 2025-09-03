"use client";

import React from "react";
import {
  Plus, Rocket, Play, Pause, Square, RefreshCw, MoreVertical, Gauge, ClipboardList,
  Folder, SlidersHorizontal, Cable, Settings as SettingsIcon, Eye, Link2
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Progress } from "@/components/ui/progress";

/* ===========================
   Types
   =========================== */

type JobStatus = "QUEUED" | "RUNNING" | "PAUSED" | "FAILED" | "SUCCEEDED" | "CANCELED";

type Job = {
  id: string;
  name: string;
  kind: string;
  status: JobStatus;
  progressPct?: number;
  speed?: string | null;
  etaSec?: number | null;
  createdAt?: string;
};

type Preset = { id: string; name: string; summary?: string };
type Destination = { id: string; name: string; uri?: string; kind?: string };
type Watchfolder = {
  id: string;
  path: string;
  recursive?: boolean;
  include_pattern?: string | null;
  exclude_pattern?: string | null;
  rule_preset_id?: string | null;
  enabled?: boolean;
};

/* ===========================
   API client (REST + WS)
   =========================== */

const API_BASE =
  (typeof window !== "undefined" && (window as any).__API_BASE__) ||
  process.env.NEXT_PUBLIC_API_BASE ||
  "http://localhost:8080/v1";

const WS_BASE =
  (typeof window !== "undefined" && (window as any).__WS_BASE__) ||
  process.env.NEXT_PUBLIC_WS_BASE ||
  API_BASE.replace(/^http/, "ws").replace(/\/v1$/, "") + "/ws";

const API_KEY = typeof window !== "undefined" ? localStorage.getItem("apiKey") || "" : "";

async function apiFetch(path: string, init?: RequestInit) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(API_KEY ? { "X-API-Key": API_KEY } : {}),
  };
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers: { ...headers, ...(init?.headers || {}) } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  if (res.status === 204) return null;
  return res.json();
}

function mapJobFromApi(j: any): Job {
  return {
    id: j.id,
    name: j.name || j.metadata?.name || j.kind,
    kind: j.kind,
    status: (j.status || "QUEUED") as JobStatus,
    progressPct: j.progress?.pct ?? (j.status === "SUCCEEDED" ? 100 : 0),
    speed: j.progress?.speed ?? null,
    etaSec: j.progress?.eta_sec ?? null,
    createdAt: j.created_at || new Date().toISOString(),
  };
}

async function apiListJobs(): Promise<Job[]> {
  const res = await apiFetch(`/jobs?limit=200`).catch(() => ({ items: [] }));
  const items = (res as any)?.items ?? res ?? [];
  return (items as any[]).map(mapJobFromApi);
}
async function apiMutateJob(id: string, action: "pause" | "resume" | "cancel" | "prioritize", priority?: number) {
  return apiFetch(`/jobs/${id}`, { method: "POST", body: JSON.stringify({ action, priority }) });
}
async function apiCreateJob(payload: any) {
  return apiFetch(`/jobs`, { method: "POST", body: JSON.stringify(payload) });
}
async function apiListPresets(): Promise<Preset[]> {
  const res = await apiFetch(`/presets`).catch(() => []);
  const items = (res as any)?.items ?? res ?? [];
  return items as Preset[];
}
async function apiListDestinations(): Promise<Destination[]> {
  const res = await apiFetch(`/destinations`).catch(() => []);
  const items = (res as any)?.items ?? res ?? [];
  return items as Destination[];
}
async function apiListWatchfolders(): Promise<Watchfolder[]> {
  const res = await apiFetch(`/watchfolders`).catch(() => []);
  const items = (res as any)?.items ?? res ?? [];
  return items as Watchfolder[];
}
async function apiCreateWatchfolder(body: any) {
  return apiFetch(`/watchfolders`, { method: "POST", body: JSON.stringify(body) });
}
async function apiUpdateWatchfolder(id: string, body: any) {
  return apiFetch(`/watchfolders/${id}`, { method: "POST", body: JSON.stringify(body) });
}
async function apiAnalyze(uri: string) {
  return apiFetch(`/analysis`, { method: "POST", body: JSON.stringify({ uri }) });
}

/* ===========================
   Helpers
   =========================== */

function inferFormatFromPath(path: string): string {
  const m = path.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = m?.[1];
  if (ext === "mp4" || ext === "m4v") return "mp4";
  if (ext === "mov") return "mov";
  if (ext === "mkv") return "matroska";
  if (ext === "ts" || ext === "m2ts") return "mpegts";
  if (ext === "flv") return "flv";
  return "mp4";
}
function fmtEta(sec?: number | null) {
  if (!sec && sec !== 0) return "—";
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m ? `${m}m ${r}s` : `${r}s`;
}
function extListToRegex(s: string) {
  const list = (s || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => x.replace(/^\./, "").replace(/[^a-z0-9_+\-]/gi, ""));
  if (!list.length) return "";
  return `\\.(?:${list.join("|")})$`;
}

/* ===========================
   Page Shell
   =========================== */

type View = "dashboard" | "jobs" | "new" | "watch" | "presets" | "dests" | "analysis" | "settings";

export default function Page() {
  const [view, setView] = React.useState<View>("dashboard");
  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="w-64 border-r bg-white">
        <div className="p-4">
          <div className="text-xl font-bold">Universal Transcoder</div>
          <div className="text-xs text-slate-500">API: <code>{API_BASE}</code></div>
        </div>
        <nav className="px-2 space-y-1">
          <NavBtn icon={<Gauge className="w-4 h-4" />} label="Dashboard" active={view === "dashboard"} onClick={() => setView("dashboard")} />
          <NavBtn icon={<ClipboardList className="w-4 h-4" />} label="Jobs" active={view === "jobs"} onClick={() => setView("jobs")} />
          <NavBtn icon={<Rocket className="w-4 h-4" />} label="New Job" active={view === "new"} onClick={() => setView("new")} />
          <NavBtn icon={<Folder className="w-4 h-4" />} label="Watch Folders" active={view === "watch"} onClick={() => setView("watch")} />
          <NavBtn icon={<SlidersHorizontal className="w-4 h-4" />} label="Presets" active={view === "presets"} onClick={() => setView("presets")} />
          <NavBtn icon={<Cable className="w-4 h-4" />} label="Destinations" active={view === "dests"} onClick={() => setView("dests")} />
          <NavBtn icon={<Eye className="w-4 h-4" />} label="Analysis" active={view === "analysis"} onClick={() => setView("analysis")} />
          <NavBtn icon={<SettingsIcon className="w-4 h-4" />} label="Settings" active={view === "settings"} onClick={() => setView("settings")} />
        </nav>
      </aside>

      {/* Main */}
      <main className="flex-1 bg-slate-50 p-6">
        {view === "dashboard" && <Dashboard onCreate={() => setView("new")} />}
        {view === "jobs" && <JobsTable />}
        {view === "new" && <NewJobWizard onCreated={() => setView("jobs")} />}
        {view === "watch" && <WatchFoldersView />}
        {view === "presets" && <PresetsView />}
        {view === "dests" && <DestinationsView />}
        {view === "analysis" && <AnalysisView />}
        {view === "settings" && <SettingsView />}
      </main>
    </div>
  );
}

function NavBtn({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick?: () => void }) {
  return (
    <Button variant={active ? "default" : "ghost"} className="w-full justify-start gap-2" onClick={onClick}>
      {icon}
      {label}
    </Button>
  );
}

/* ===========================
   Dashboard
   =========================== */

function Dashboard({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-2xl font-semibold">Dashboard</div>
          <div className="text-sm text-slate-600">Monitor, create jobs, and review analysis.</div>
        </div>
        <Button className="gap-2" onClick={onCreate}><Plus className="w-4 h-4" />New Job</Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="rounded-2xl">
          <CardHeader className="pb-2"><CardTitle className="text-sm">API</CardTitle></CardHeader>
          <CardContent className="text-sm text-slate-600">
            <div><b>REST:</b> <code>{API_BASE}</code></div>
            <div><b>WS:</b> <code>{WS_BASE}</code></div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Tips</CardTitle></CardHeader>
          <CardContent className="text-sm text-slate-600">
            <ul className="list-disc pl-5 space-y-1">
              <li>File→Stream loop: <code>-stream_loop N</code> (or <code>-1</code> infinite).</li>
              <li>Throttle playback for file→stream with <code>-re</code>.</li>
              <li>Auto-remux when codecs/container are compatible.</li>
            </ul>
          </CardContent>
        </Card>
        <Card className="rounded-2xl">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Quick Links</CardTitle></CardHeader>
          <CardContent className="text-sm text-slate-600 space-x-2">
            <a href="https://ffmpeg.org/ffmpeg.html" target="_blank" rel="noreferrer">
              <Button variant="outline" className="gap-2"><Link2 className="w-4 h-4" />FFmpeg docs</Button>
            </a>
            <Button variant="outline" onClick={onCreate} className="gap-2"><Rocket className="w-4 h-4" />Create</Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/* ===========================
   Jobs
   =========================== */

function JobsTable() {
  const [jobs, setJobs] = React.useState<Job[]>([]);
  const [filterStatus, setFilterStatus] = React.useState<"all" | JobStatus>("all");
  const [loading, setLoading] = React.useState(false);
  const [selected, setSelected] = React.useState<Job | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    try {
      const j = await apiListJobs();
      setJobs(j);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  const filtered = React.useMemo(
    () => jobs.filter(j => (filterStatus === "all" ? true : j.status === filterStatus)),
    [jobs, filterStatus]
  );

  // Live progress via WS
  React.useEffect(() => {
    if (!selected?.id) return;
    setDrawerOpen(true);
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(`${WS_BASE}/jobs/${selected.id}`);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          setSelected(prev => prev ? {
            ...prev,
            progressPct: msg.pct ?? prev.progressPct,
            speed: msg.speed ?? prev.speed,
            etaSec: msg.eta_sec ?? prev.etaSec,
            status: (msg.status || prev.status) as JobStatus
          } : prev);
        } catch {}
      };
    } catch (e) { console.warn("WS error", e); }
    return () => { ws && ws.close(); };
  }, [selected?.id]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-2xl font-semibold">Jobs</div>
          <div className="text-sm text-slate-600">Queue, progress, and actions.</div>
        </div>
        <div className="flex items-center gap-2">
          <Select value={filterStatus} onValueChange={(v: any) => setFilterStatus(v)}>
            <SelectTrigger className="w-40"><SelectValue placeholder="Filter status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="QUEUED">Queued</SelectItem>
              <SelectItem value="RUNNING">Running</SelectItem>
              <SelectItem value="FAILED">Failed</SelectItem>
              <SelectItem value="SUCCEEDED">Succeeded</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={refresh} className="gap-2"><RefreshCw className="w-4 h-4" />Refresh</Button>
        </div>
      </div>

      <Card className="rounded-2xl">
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Progress</TableHead>
                <TableHead>Speed</TableHead>
                <TableHead>ETA</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((j) => (
                <TableRow key={j.id}>
                  <TableCell className="font-medium">{j.name}</TableCell>
                  <TableCell>{j.kind}</TableCell>
                  <TableCell>{j.status}</TableCell>
                  <TableCell className="w-[220px]">
                    <div className="flex items-center gap-2">
                      <Progress value={j.progressPct ?? 0} className="w-40" />
                      <span className="text-xs text-slate-600">{j.progressPct ? `${Math.round(j.progressPct)}%` : "—"}</span>
                    </div>
                  </TableCell>
                  <TableCell>{j.speed || "—"}</TableCell>
                  <TableCell>{fmtEta(j.etaSec)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => setSelected(j)}>View</Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" variant="outline" className="px-2"><MoreVertical className="w-4 h-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => apiMutateJob(j.id, "pause")} className="gap-2"><Pause className="w-4 h-4" />Pause</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => apiMutateJob(j.id, "resume")} className="gap-2"><Play className="w-4 h-4" />Resume</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => apiMutateJob(j.id, "cancel")} className="gap-2"><Square className="w-4 h-4" />Cancel</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-slate-500 py-6">
                    No jobs yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Drawer */}
      <Sheet open={drawerOpen} onOpenChange={(o) => { setDrawerOpen(o); if (!o) setSelected(null); }}>
        <SheetContent className="w-[520px] sm:max-w-none">
          <SheetHeader>
            <SheetTitle>Job details</SheetTitle>
            <SheetDescription>Live progress via WebSocket.</SheetDescription>
          </SheetHeader>
          {selected ? (
            <div className="mt-4 space-y-3">
              <div className="text-sm"><span className="font-medium">ID:</span> {selected.id}</div>
              <div className="text-sm"><span className="font-medium">Name:</span> {selected.name}</div>
              <div className="text-sm"><span className="font-medium">Kind:</span> {selected.kind}</div>
              <div className="text-sm"><span className="font-medium">Status:</span> {selected.status}</div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <div className="text-slate-600">Progress</div>
                  <div className="text-slate-600">{selected.progressPct ? `${Math.round(selected.progressPct)}%` : "—"}</div>
                </div>
                <Progress value={selected.progressPct ?? 0} />
              </div>
              <div className="grid grid-cols-3 gap-3 text-sm">
                <div className="p-2 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">Speed</div>
                  <div className="font-medium">{selected.speed || "—"}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">ETA</div>
                  <div className="font-medium">{fmtEta(selected.etaSec)}</div>
                </div>
                <div className="p-2 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">Created</div>
                  <div className="font-medium">{selected.createdAt?.replace("T"," ").replace("Z","")}</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 text-sm text-slate-600">No job selected.</div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* ===========================
   New Job Wizard
   =========================== */

function NewJobWizard({ onCreated }: { onCreated?: () => void }) {
  const [kind, setKind] = React.useState<"file2file" | "file2stream" | "stream2file" | "stream2stream" | "analyze">("file2file");
  const [inputUri, setInputUri] = React.useState("");
  const [outputType, setOutputType] = React.useState<"file"|"rtmp"|"srt"|"hls"|"udp">("file");
  const [dest, setDest] = React.useState("");
  const [videoCodec, setVideoCodec] = React.useState("");
  const [audioCodec, setAudioCodec] = React.useState("");
  const [crfOrBitrate, setCrfOrBitrate] = React.useState("");
  const [resolution, setResolution] = React.useState("");
  const [copyIfCompatible, setCopyIfCompatible] = React.useState(true);
  const [retryNetwork, setRetryNetwork] = React.useState(true);
  const [throttle, setThrottle] = React.useState(true);
  const [thumbnails, setThumbnails] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  // Loop controls for file→stream
  const [loopMode, setLoopMode] = React.useState<"none"|"times"|"infinite">("none");
  const [loopCount, setLoopCount] = React.useState<number>(1);

  const handleSubmit = async () => {
    if (!inputUri) return alert("Input is required");
    if (kind !== "analyze" && !dest) return alert("Destination is required");

    // infer input type
    const inputType: "file"|"url"|"stream" =
      inputUri.startsWith("rtmp://") || inputUri.startsWith("srt://") ? "stream" :
      (inputUri.startsWith("http://") || inputUri.startsWith("https://")) ? "url" : "file";

    const inputSpec: any = { type: inputType, uri: inputUri, options: {} };

    if (kind === "file2stream" && loopMode !== "none") {
      (inputSpec.options as any).stream_loop = loopMode === "infinite" ? -1 : Math.max(1, loopCount|0);
    }

    const out: any = { type: outputType === "file" ? "file" : "stream" };
    if (out.type === "stream") {
      out.protocol = outputType;
      out.uri = dest;
      out.container = { format: outputType === "rtmp" ? "flv" : outputType === "hls" ? "hls" : "mpegts" };
    } else {
      out.uri = dest;
      out.container = { format: inferFormatFromPath(dest) };
    }

    const v: any = {};
    if (videoCodec) v.codec = videoCodec;
    if (crfOrBitrate) {
      if (/^[0-9]+[kKmM]$/.test(crfOrBitrate)) v.bitrate = crfOrBitrate;
      else if (/^[0-9]+$/.test(crfOrBitrate)) v.crf = parseInt(crfOrBitrate, 10);
    }
    if (resolution && /\d+x\d+/.test(resolution)) {
      const [w,h] = resolution.toLowerCase().split("x");
      v.width = parseInt(w,10); v.height = parseInt(h,10);
    }

    const a: any = {};
    if (audioCodec) a.codec = audioCodec;

    if (Object.keys(v).length || Object.keys(a).length) out.encoding = {
      video: Object.keys(v).length ? v : undefined,
      audio: Object.keys(a).length ? a : undefined,
    };

    const payload: any = {
      kind,
      name: `${kind} ${new Date().toISOString()}`,
      inputs: [inputSpec],
      outputs: kind === "analyze" ? [] : [out],
      policy: { copy_if_compatible: copyIfCompatible, max_retries: retryNetwork ? 3 : 0, retry_backoff: "exp" },
      metadata: { throttle, thumbnails },
    };

    try {
      setSubmitting(true);
      await apiCreateJob(payload);
      onCreated && onCreated();
    } catch (e: any) {
      alert("Failed to create job: " + (e?.message || String(e)));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-2xl font-semibold">Create Job</div>
          <div className="text-sm text-slate-600">Configure inputs, outputs, and policies.</div>
        </div>
      </div>

      <Card className="rounded-2xl">
        <CardHeader className="pb-0"><CardTitle className="text-sm">Inputs</CardTitle></CardHeader>
        <CardContent className="space-y-3 pt-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <div className="text-xs text-slate-600 mb-1">Kind</div>
              <Select value={kind} onValueChange={(v: any)=>setKind(v)}>
                <SelectTrigger><SelectValue placeholder="Select kind" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="file2file">File → File</SelectItem>
                  <SelectItem value="file2stream">File → Stream</SelectItem>
                  <SelectItem value="stream2file">Stream → File</SelectItem>
                  <SelectItem value="stream2stream">Stream → Stream</SelectItem>
                  <SelectItem value="analyze">Analyze (ffprobe)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <div className="text-xs text-slate-600 mb-1">Input (path or URL)</div>
              <div className="flex gap-2">
                <Input value={inputUri} onChange={(e)=>setInputUri(e.target.value)} placeholder="e.g., /media/clip.mp4 or rtmp://..." />
                <Button variant="outline" title="Clear" onClick={()=>setInputUri("")}><Link2 className="w-4 h-4" /></Button>
              </div>
              <div className="text-xs text-slate-500 mt-1">Tip: File→Stream will auto-throttle (-re) unless you disable it below.</div>
            </div>
          </div>

          {kind === "file2stream" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <div className="text-xs text-slate-600 mb-1">Loop</div>
                <Select value={loopMode} onValueChange={(v:any)=>setLoopMode(v)}>
                  <SelectTrigger><SelectValue placeholder="Loop mode" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No loop</SelectItem>
                    <SelectItem value="times">Repeat N times</SelectItem>
                    <SelectItem value="infinite">Infinite</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {loopMode === "times" && (
                <div>
                  <div className="text-xs text-slate-600 mb-1">Count</div>
                  <Input type="number" min={1} value={loopCount} onChange={(e)=>setLoopCount(parseInt(e.target.value||"1",10))}/>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {kind !== "analyze" && (
        <Card className="rounded-2xl">
          <CardHeader className="pb-0"><CardTitle className="text-sm">Outputs</CardTitle></CardHeader>
          <CardContent className="space-y-3 pt-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <div className="text-xs text-slate-600 mb-1">Output Type</div>
                <Select value={outputType} onValueChange={(v:any)=>setOutputType(v)}>
                  <SelectTrigger><SelectValue placeholder="Type" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="file">File</SelectItem>
                    <SelectItem value="rtmp">RTMP</SelectItem>
                    <SelectItem value="srt">SRT</SelectItem>
                    <SelectItem value="hls">HLS</SelectItem>
                    <SelectItem value="udp">UDP (MPEG-TS)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2">
                <div className="text-xs text-slate-600 mb-1">Destination (path or URI)</div>
                <Input value={dest} onChange={(e)=>setDest(e.target.value)} placeholder={outputType==='file' ? "/media/out.mp4" : "rtmp://host/app/stream"} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input value={videoCodec} onChange={(e)=>setVideoCodec(e.target.value)} placeholder="Video codec (e.g., h264)" />
              <Input value={audioCodec} onChange={(e)=>setAudioCodec(e.target.value)} placeholder="Audio codec (e.g., aac)" />
              <Input value={crfOrBitrate} onChange={(e)=>setCrfOrBitrate(e.target.value)} placeholder="CRF or Bitrate (e.g., 23 or 5M)" />
              <Input value={resolution} onChange={(e)=>setResolution(e.target.value)} placeholder="Resolution (e.g., 1920x1080)" />
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="rounded-2xl">
        <CardHeader className="pb-0"><CardTitle className="text-sm">Policy & Options</CardTitle></CardHeader>
        <CardContent className="space-y-3 pt-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="flex items-center gap-2 text-sm text-slate-700">
              <Switch checked={copyIfCompatible} onCheckedChange={setCopyIfCompatible} /> Auto-remux (copy if compatible)
            </div>
            <div className="flex items-center gap-2 text-sm text-slate-700">
              <Switch checked={retryNetwork} onCheckedChange={setRetryNetwork} /> Retry on network errors
            </div>
            <div className="flex items-center gap-2 text-sm text-slate-700">
              <Switch checked={throttle} onCheckedChange={setThrottle} /> Throttle file playback (-re)
            </div>
            <div className="flex items-center gap-2 text-sm text-slate-700">
              <Switch checked={thumbnails} onCheckedChange={setThumbnails} /> Generate thumbnails
            </div>
          </div>

          <div className="mt-2">
            <div className="text-xs text-slate-600 mb-1">Review</div>
            <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
              <li>Kind: <b className="capitalize">{kind}</b></li>
              <li>Input: <b>{inputUri || "—"}</b></li>
              {kind !== "analyze" && <li>Output: <b>{dest || "—"}</b> ({outputType})</li>}
              <li>Copy if compatible: <b>{copyIfCompatible ? "Yes" : "No"}</b></li>
              {kind === "file2stream" && <li>Loop: <b>{loopMode === "none" ? "No" : loopMode === "infinite" ? "Infinite" : `${loopCount} times`}</b></li>}
            </ul>
          </div>

          <div className="flex justify-end">
            <Button disabled={submitting} onClick={handleSubmit} className="gap-2">
              <Rocket className="w-4 h-4" /> {submitting ? "Submitting…" : "Submit Job"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/* ===========================
   Watch Folders
   =========================== */

function WatchFoldersView() {
  const [folders, setFolders] = React.useState<Watchfolder[]>([]);
  const [presets, setPresets] = React.useState<Preset[]>([]);
  const [open, setOpen] = React.useState<boolean>(false);
  const [editing, setEditing] = React.useState<any>(null);

  const loadAll = React.useCallback(async () => {
    try { setFolders(await apiListWatchfolders()); } catch { setFolders([]); }
    try { setPresets(await apiListPresets()); } catch { setPresets([]); }
  }, []);

  React.useEffect(() => { loadAll(); }, [loadAll]);

  const startNew = () => {
    setEditing({ id: null, path: "", recursive: true, presetId: "", include: "", exclude: "", extList: "" });
    setOpen(true);
  };
  const startEdit = (w: any) => {
    setEditing({
      id: w.id, path: w.path, recursive: !!w.recursive,
      presetId: w.rule_preset_id || "", include: w.include_pattern || "", exclude: w.exclude_pattern || "",
      extList: ""
    });
    setOpen(true);
  };

  const save = async () => {
    if (!editing?.path) return alert("Path is required");
    const excludeCombined = editing.exclude || extListToRegex(editing.extList || "");
    const body: any = {
      path: editing.path, recursive: !!editing.recursive,
      rule_preset_id: editing.presetId || null,
      include_pattern: editing.include || null,
      exclude_pattern: excludeCombined || null,
    };
    try {
      if (editing.id) await apiUpdateWatchfolder(editing.id, body);
      else await apiCreateWatchfolder(body);
      await loadAll(); setOpen(false); setEditing(null);
    } catch (e: any) {
      alert("Failed to save watch folder: " + (e?.message || String(e)));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-2xl font-semibold">Watch Folders</div>
          <div className="text-sm text-slate-600">Automate ingest with per-folder rules. Exclude file types for file→file flows.</div>
        </div>
        <Button variant="outline" className="gap-2" onClick={startNew}><Plus className="w-4 h-4" />Add Folder</Button>
      </div>

      <Card className="rounded-2xl">
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Path</TableHead>
                <TableHead>Preset</TableHead>
                <TableHead>Include</TableHead>
                <TableHead>Exclude</TableHead>
                <TableHead>Enabled</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {folders.map((w:any) => (
                <TableRow key={w.id}>
                  <TableCell className="font-medium">{w.path}</TableCell>
                  <TableCell>{presets.find(p=>p.id===w.rule_preset_id)?.name || "—"}</TableCell>
                  <TableCell className="truncate max-w-xs">{w.include_pattern || "—"}</TableCell>
                  <TableCell className="truncate max-w-xs">{w.exclude_pattern || "—"}</TableCell>
                  <TableCell>
                    <Switch checked={!!w.enabled} onCheckedChange={async (val)=>{ try { await apiUpdateWatchfolder(w.id, { enabled: val, is_enabled: val }); loadAll(); } catch(e){ alert("Failed to update"); } }} />
                  </TableCell>
                  <TableCell className="text-right"><Button variant="outline" size="sm" onClick={()=>startEdit(w)}>Edit</Button></TableCell>
                </TableRow>
              ))}
              {folders.length === 0 && (
                <TableRow><TableCell colSpan={6} className="text-center text-slate-500 py-6">No watch folders configured.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Sheet open={open} onOpenChange={(o)=>{ if(!o){ setOpen(false); setEditing(null);} }}>
        <SheetContent className="w-[560px] sm:max-w-none">
          <SheetHeader>
            <SheetTitle>{editing?.id ? "Edit Watch Folder" : "Add Watch Folder"}</SheetTitle>
            <SheetDescription>Define include/exclude patterns. “Exclude file types” compiles to a regex saved into <em>exclude_pattern</em>.</SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <div className="text-sm text-slate-600">Folder path</div>
              <Input value={editing?.path || ""} onChange={(e)=>setEditing((s:any)=>({...s, path: e.target.value}))} placeholder="/mnt/incoming/prores"/>
              <div className="flex items-center gap-2 text-sm text-slate-600"><Switch checked={!!editing?.recursive} onCheckedChange={(v)=>setEditing((s:any)=>({...s, recursive: v}))}/> Recursive</div>
            </div>

            <div className="space-y-2">
              <div className="text-sm text-slate-600">Preset (optional)</div>
              <Select value={editing?.presetId || ""} onValueChange={(v)=>setEditing((s:any)=>({...s, presetId: v}))}>
                <SelectTrigger><SelectValue placeholder="Choose a preset"/></SelectTrigger>
                <SelectContent>
                  <SelectItem value="">—</SelectItem>
                  {presets.map(p=> (<SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2">
                <div className="text-sm text-slate-600">Exclude file types (comma-separated)</div>
                <Input value={editing?.extList || ""} onChange={(e)=> setEditing((s:any)=>({ ...s, extList: e.target.value }))} placeholder=".srt,.nfo,.jpg,.png,.txt,.tmp"/>
                <div className="text-xs text-slate-500">Compiles to <code>\.(?:srt|nfo|jpg)$</code> stored in <em>exclude_pattern</em>.</div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={()=> setEditing((s:any)=>({ ...s, extList: ".srt,.nfo,.txt,.jpg,.png,.ds_store,.tmp" }))}>Common noise</Button>
                  <Button size="sm" variant="outline" onClick={()=> setEditing((s:any)=>({ ...s, exclude: extListToRegex(s.extList || "") }))}>Compile</Button>
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-sm text-slate-600">Exclude pattern (regex)</div>
                <Input value={editing?.exclude || ""} onChange={(e)=> setEditing((s:any)=>({ ...s, exclude: e.target.value }))} placeholder="\\.(?:srt|jpg|png)$"/>
                <div className="text-sm text-slate-600 mt-4">Include pattern (optional)</div>
                <Input value={editing?.include || ""} onChange={(e)=> setEditing((s:any)=>({ ...s, include: e.target.value }))} placeholder="e.g., \\.(?:mov|mp4|mkv)$"/>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={()=>{ setOpen(false); setEditing(null); }}>Cancel</Button>
              <Button onClick={save}>Save</Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* ===========================
   Presets
   =========================== */

function PresetsView() {
  const [presets, setPresets] = React.useState<Preset[]>([]);
  React.useEffect(() => { apiListPresets().then(setPresets).catch(()=>setPresets([])); }, []);
  return (
    <div className="space-y-4">
      <div className="text-2xl font-semibold">Presets</div>
      <Card className="rounded-2xl">
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow><TableHead>Name</TableHead><TableHead>Summary</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {presets.map(p=>(
                <TableRow key={p.id}><TableCell className="font-medium">{p.name}</TableCell><TableCell>{p.summary || "—"}</TableCell></TableRow>
              ))}
              {presets.length===0 && <TableRow><TableCell colSpan={2} className="text-center text-slate-500 py-6">No presets yet.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

/* ===========================
   Destinations
   =========================== */

function DestinationsView() {
  const [dests, setDests] = React.useState<Destination[]>([]);
  React.useEffect(() => { apiListDestinations().then(setDests).catch(()=>setDests([])); }, []);
  return (
    <div className="space-y-4">
      <div className="text-2xl font-semibold">Destinations</div>
      <Card className="rounded-2xl">
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow><TableHead>Name</TableHead><TableHead>Kind</TableHead><TableHead>URI</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {dests.map(d=>(
                <TableRow key={d.id}><TableCell className="font-medium">{d.name}</TableCell><TableCell>{d.kind || "—"}</TableCell><TableCell className="truncate max-w-md">{d.uri || "—"}</TableCell></TableRow>
              ))}
              {dests.length===0 && <TableRow><TableCell colSpan={3} className="text-center text-slate-500 py-6">No destinations yet.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

/* ===========================
   Analysis
   =========================== */

function AnalysisView() {
  const [uri, setUri] = React.useState("");
  const [result, setResult] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);

  const run = async () => {
    if (!uri) return alert("Enter a file/URL to analyze");
    setLoading(true);
    try { const res = await apiAnalyze(uri); setResult(res); }
    catch(e:any){ alert("Analyze failed: "+(e?.message||String(e))); }
    finally { setLoading(false); }
  };

  return (
    <div className="space-y-4">
      <div className="text-2xl font-semibold">Analysis</div>
      <Card className="rounded-2xl">
        <CardContent className="space-y-3 pt-6">
          <div className="text-sm text-slate-600">Input (path or URL)</div>
          <div className="flex gap-2">
            <Input value={uri} onChange={(e)=>setUri(e.target.value)} placeholder="/media/test.mp4"/>
            <Button onClick={run} disabled={loading} className="gap-2"><Eye className="w-4 h-4"/>{loading? "Analyzing…" : "Analyze"}</Button>
          </div>
          <pre className="bg-slate-900 text-slate-100 p-3 rounded-lg text-xs overflow-auto max-h-[420px]">{result ? JSON.stringify(result, null, 2) : "No result yet."}</pre>
        </CardContent>
      </Card>
    </div>
  );
}

/* ===========================
   Settings
   =========================== */

function SettingsView() {
  const [apiKey, setApiKey] = React.useState<string>(typeof window !== "undefined" ? (localStorage.getItem("apiKey") || "") : "");
  const save = () => { localStorage.setItem("apiKey", apiKey || ""); alert("Saved."); };

  return (
    <div className="space-y-4">
      <div className="text-2xl font-semibold">Settings</div>
      <Card className="rounded-2xl">
        <CardContent className="space-y-4 pt-6">
          <div className="text-sm text-slate-600">API Base</div>
          <div className="p-2 bg-slate-50 rounded-lg text-sm"><code>{API_BASE}</code></div>
          <div className="text-sm text-slate-600">WS Base</div>
          <div className="p-2 bg-slate-50 rounded-lg text-sm"><code>{WS_BASE}</code></div>

          <div className="text-sm text-slate-600">API Key (optional)</div>
          <div className="flex gap-2">
            <Input value={apiKey} onChange={(e)=>setApiKey(e.target.value)} placeholder="X-API-Key header value"/>
            <Button onClick={save}>Save</Button>
          </div>

          <div className="text-xs text-slate-500">You can also override at runtime via DevTools:
            <pre className="mt-2 bg-slate-100 p-2 rounded">{`window.__API_BASE__="http://localhost:8080/v1"; window.__WS_BASE__="ws://localhost:8080/ws"; location.reload();`}</pre>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
