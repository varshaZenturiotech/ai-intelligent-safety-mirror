"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDecartRealtime } from "../../hooks/useDecartRealtime";
import { useIkawnRealtime } from "../../hooks/useIkawnRealtime";
import { usePoseLandmarker } from "../../hooks/usePoseLandmarker";
import {
  SCBA_CHECKLIST,
  SCBA_ITEMS,
  SCBA_SESSION_SECONDS,
  SCBA_VIEW_ORDER,
  type ScbaItem,
  type ScbaLook,
  type ScbaView,
} from "../../lib/scba";

type Selection = { item: ScbaItem; view: ScbaView };
type ScbaProvider = "decart" | "ikawn";

async function loadReference(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Reference image not found at ${url}`);
  return res.blob();
}

async function shrink(blob: Blob, maxSize = 1024): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxSize / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image conversion failed"))), "image/jpeg", 0.85)
  );
}

/** Body yaw (0 = facing camera, +-PI = back to camera) -> which reference view to show */
function viewFromYaw(yaw: number): ScbaView {
  const deg = (Math.abs(yaw) * 180) / Math.PI;
  if (deg < 35) return "front";
  if (deg < 125) return "side";
  return "back";
}

export default function ScbaMirrorPage() {
  const [provider, setProvider] = useState<ScbaProvider>("decart");
  const decart = useDecartRealtime();
  const ikawn = useIkawnRealtime();

  const {
    disconnect: disconnectDecart,
    connect: connectDecart,
    clientRef: decartClientRef,
  } = decart;
  const {
    disconnect: disconnectIkawn,
    connect: connectIkawn,
    clientRef: ikawnClientRef,
  } = ikawn;

  const status = provider === "ikawn" ? ikawn.status : decart.status;
  const error = provider === "ikawn" ? ikawn.error : decart.error;
  const activeClientRef = provider === "ikawn" ? ikawnClientRef : decartClientRef;

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const selectedRef = useRef<Selection | null>(null);
  const blobCache = useRef<Map<string, Blob>>(new Map());

  const poseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const autoViewRef = useRef(true);
  const busyRef = useRef(false);
  const startingRef = useRef(false);
  const [running, setRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(SCBA_SESSION_SECONDS);
  const [localError, setLocalError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedView, setSelectedView] = useState<ScbaView>("front");
  const [autoView, setAutoView] = useState(true);
  const [applying, setApplying] = useState(false);
  const [checked, setChecked] = useState<boolean[]>(() => SCBA_CHECKLIST.map(() => false));

  // Sync initial provider from ?provider=ikawn | ?provider=decart
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("provider");
    if (param === "ikawn" || param === "decart") {
      setProvider(param);
    }
  }, []);

  // Pose tracking runs locally in the browser (no provider credits) to detect front / side / back
  const { latestBodyAnchorRef } = usePoseLandmarker({
    videoRef: localVideoRef,
    canvasRef: poseCanvasRef,
    isCameraRunning: running,
    showSkeleton: false,
  });

  // Load (and cache) a view's reference image, resized for the AI provider
  const getBlob = useCallback(async (look: ScbaLook) => {
    const cached = blobCache.current.get(look.image);
    if (cached) return cached;
    const small = await shrink(await loadReference(look.image));
    blobCache.current.set(look.image, small);
    return small;
  }, []);

  const applySelection = useCallback(
    async ({ item, view }: Selection) => {
      const look = item.views[view];
      if (!look) return;
      const blob = await getBlob(look);
      await activeClientRef.current?.setImage(blob, { prompt: look.prompt, enhance: false });
    },
    [activeClientRef, getBlob]
  );

  // Pick an item + view: remember it, and if the stream is live, update the video right away
  const choose = useCallback(
    async (item: ScbaItem, view: ScbaView) => {
      setLocalError(null);
      const sel = { item, view };
      selectedRef.current = sel;
      setSelectedId(item.id);
      setSelectedView(view);
      if (!activeClientRef.current) return; // not started yet: applied on Start
      busyRef.current = true;
      setApplying(true);
      try {
        await applySelection(sel);
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : "Could not apply item");
      } finally {
        busyRef.current = false;
        setApplying(false);
      }
    },
    [activeClientRef, applySelection]
  );

  const selectItem = useCallback(
    (item: ScbaItem) => {
      const first = SCBA_VIEW_ORDER.find((v) => item.views[v]) ?? "front";
      return choose(item, first);
    },
    [choose]
  );

  const stop = useCallback(() => {
    disconnectDecart();
    disconnectIkawn();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setRunning(false);
    startingRef.current = false;
  }, [disconnectDecart, disconnectIkawn]);

  const switchProvider = useCallback(
    (next: ScbaProvider) => {
      if (next === provider) return;
      if (running) stop();
      setLocalError(null);
      setProvider(next);
      const url = new URL(window.location.href);
      url.searchParams.set("provider", next);
      window.history.replaceState({}, "", url.toString());
    },
    [provider, running, stop]
  );

  const start = useCallback(async () => {
    if (startingRef.current) return; // ignore double clicks: each extra connection is billed
    startingRef.current = true;
    setLocalError(null);
    try {
      const videoConstraints =
        provider === "ikawn"
          ? { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }
          : { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } };

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: videoConstraints,
      });
      streamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      setRunning(true);

      const onRemoteStream = (remote: MediaStream) => {
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remote;
      };

      if (provider === "ikawn") {
        // iKawn requires a referenceImage for capability: "tryon"
        if (!selectedRef.current && SCBA_ITEMS.length > 0) {
          const defaultItem = SCBA_ITEMS[0];
          const defaultView = SCBA_VIEW_ORDER.find((v) => defaultItem.views[v]) ?? "front";
          selectedRef.current = { item: defaultItem, view: defaultView };
          setSelectedId(defaultItem.id);
          setSelectedView(defaultView);
        }
        const initialSel = selectedRef.current;
        const initialLook = initialSel ? initialSel.item.views[initialSel.view] : undefined;
        const initialBlob = initialLook ? await getBlob(initialLook) : undefined;

        const rt = await connectIkawn({
          stream,
          referenceImage: initialBlob,
          prompt: initialLook?.prompt,
          onRemoteStream,
        });
        if (!rt) {
          stop();
          return;
        }
      } else {
        const res = await fetch("/api/tokens", { method: "POST" });
        if (!res.ok) throw new Error(`Token request failed (${res.status}). Is DECART_API_KEY set in .env.local?`);
        const { apiKey } = await res.json();

        const rt = await connectDecart({
          apiKey,
          stream,
          onRemoteStream,
        });
        if (!rt) {
          stop();
          return;
        }

        if (selectedRef.current) await applySelection(selectedRef.current);
      }

      setSecondsLeft(SCBA_SESSION_SECONDS);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Could not start");
      stop();
    }
  }, [provider, connectIkawn, connectDecart, getBlob, applySelection, stop]);

  const reset = useCallback(() => {
    setChecked(SCBA_CHECKLIST.map(() => false));
    selectedRef.current = null;
    setSelectedId(null);
    setSelectedView("front");
    autoViewRef.current = true;
    setAutoView(true);
    stop();
  }, [stop]);

  useEffect(() => () => stop(), [stop]);

  // Auto view: follow the person's turn. Needs ~0.75 s of agreement and 1.5 s between switches
  // so the reference image does not flicker while someone is mid-turn.
  useEffect(() => {
    if (!running) return;
    let candidate: ScbaView | null = null;
    let streak = 0;
    let lastSwitch = 0;
    const id = setInterval(() => {
      const sel = selectedRef.current;
      const body = latestBodyAnchorRef.current;
      if (!autoViewRef.current || !sel || !body.valid || busyRef.current) return;
      let want = viewFromYaw(body.yawRadians);
      if (!sel.item.views[want]) want = sel.item.views.front ? "front" : want;
      if (!sel.item.views[want] || want === sel.view) {
        candidate = null;
        streak = 0;
        return;
      }
      streak = candidate === want ? streak + 1 : 1;
      candidate = want;
      if (streak >= 5 && Date.now() - lastSwitch > 1500) {
        lastSwitch = Date.now();
        streak = 0;
        void choose(sel.item, want);
      }
    }, 150);
    return () => clearInterval(id);
  }, [running, latestBodyAnchorRef, choose]);

  // Credits are billed per connected second, so end the session automatically
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSecondsLeft((n) => {
        if (n <= 1) {
          clearInterval(id);
          setTimeout(() => {
            stop();
            setLocalError("Session ended automatically to save credits. Press Start Fitting to continue.");
          }, 0);
          return 0;
        }
        return n - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, stop]);

  // Hidden tab / minimised window: nobody is watching, so stop billing
  useEffect(() => {
    if (!running) return;
    const onHide = () => document.hidden && stop();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", stop);
    };
  }, [running, stop]);

  const connected = status === "connected" || status === "generating";
  const shownError = localError || error;
  const doneCount = checked.filter(Boolean).length;

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      <header className="px-6 py-3 border-b border-slate-800 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">AI Intelligent Safety Mirror: SCBA Virtual Fitting</h1>
          <p className="text-xs text-slate-400">Stand at the marked position, press Start, then turn slowly to view front, side and rear.</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span className="text-slate-400">Provider:</span>
            <select
              value={provider}
              onChange={(e) => switchProvider(e.target.value as ScbaProvider)}
              disabled={running}
              aria-label="AI Provider"
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 disabled:opacity-50"
            >
              <option value="decart">Decart (1280×720)</option>
              <option value="ikawn">iKawn (640×480)</option>
            </select>
          </label>
          <span className="text-xs px-3 py-1 rounded-full border border-slate-700 bg-slate-900">
            {connected
              ? `AI fitting live · ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")} left`
              : provider === "ikawn" && ikawn.queueStatus
                ? ikawn.queuePosition !== null
                  ? `Waiting in queue (#${ikawn.queuePosition})...`
                  : "Waiting in queue..."
                : status === "connecting"
                  ? "Connecting..."
                  : "Idle"}
          </span>
        </div>
      </header>

      <main className="flex-1 min-h-0 flex gap-4 p-4">
        <section className="relative flex-1 min-w-0 rounded-xl overflow-hidden border border-slate-800 bg-black flex items-center justify-center">
          {/* Camera shown until the AI stream arrives; both mirrored like a real mirror */}
          <canvas ref={poseCanvasRef} className="hidden" />
          <video ref={localVideoRef} autoPlay playsInline muted className="absolute inset-0 w-full h-full object-contain" style={{ transform: "scaleX(-1)" }} />
          <video ref={remoteVideoRef} autoPlay playsInline muted className={`absolute inset-0 w-full h-full object-contain transition-opacity ${connected ? "opacity-100" : "opacity-0"}`} style={{ transform: "scaleX(-1)" }} />
          {!running && (
            <div className="relative text-center text-slate-300">
              <p className="mb-1 text-base">Camera is off</p>
              <p className="text-xs text-slate-500">Press Start Fitting to begin ({provider === "ikawn" ? "iKawn" : "Decart"})</p>
            </div>
          )}
          {running && !connected && (
            <div className="absolute top-3 left-3 text-xs px-3 py-1 rounded bg-blue-500/80">
              {provider === "ikawn" && ikawn.queueStatus
                ? ikawn.queuePosition !== null
                  ? `Waiting in iKawn queue (position ${ikawn.queuePosition})...`
                  : "Waiting for an available iKawn session..."
                : `Connecting to ${provider === "ikawn" ? "iKawn" : "Decart"} AI fitting...`}
            </div>
          )}
        </section>

        <aside className="w-80 shrink-0 flex flex-col gap-4 overflow-y-auto">
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="text-sm font-semibold mb-3">Controls</h2>
            <div className="flex gap-2">
              <button onClick={start} disabled={running} className="flex-1 px-3 py-2 rounded bg-emerald-600 disabled:opacity-40 text-sm">Start Fitting</button>
              <button onClick={reset} className="flex-1 px-3 py-2 rounded bg-slate-700 text-sm">Finish / Reset</button>
            </div>
            {shownError && <p className="mt-3 text-xs text-red-400">{shownError}</p>}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="text-sm font-semibold mb-1">Select equipment</h2>
            <p className="text-[10px] text-slate-500 mb-3">
              {running ? "Tap an item to put it on in the live video." : "Pick an item now; it is applied when you press Start."}
            </p>
            {(() => {
              const sel = SCBA_ITEMS.find((i) => i.id === selectedId);
              const views = sel ? SCBA_VIEW_ORDER.filter((v) => sel.views[v]) : [];
              if (!sel || views.length < 2) return null;
              const cls = (on: boolean) =>
                `rounded-md border px-2 py-1.5 text-[11px] capitalize disabled:opacity-60 ${on ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-slate-700 text-slate-300 hover:border-slate-500"}`;
              return (
                <div className="mb-3">
                  <p className="text-[10px] text-slate-500 mb-1">
                    View: Auto follows how you are standing. The cylinder only shows from the side or back.
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      className={cls(autoView)}
                      onClick={() => {
                        autoViewRef.current = true;
                        setAutoView(true);
                      }}
                    >
                      Auto
                    </button>
                    {views.map((v) => (
                      <button
                        key={v}
                        type="button"
                        disabled={applying}
                        className={cls(!autoView && v === selectedView)}
                        onClick={() => {
                          autoViewRef.current = false;
                          setAutoView(false);
                          void choose(sel, v);
                        }}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  {autoView && <p className="mt-1 text-[10px] text-slate-500">Showing: {selectedView}</p>}
                </div>
              );
            })()}
            <div className="grid grid-cols-2 gap-2">
              {SCBA_ITEMS.map((item) => {
                const active = item.id === selectedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectItem(item)}
                    disabled={applying}
                    className={`rounded-lg border p-2 text-left transition disabled:opacity-60 ${active ? "border-emerald-500 bg-emerald-500/10" : "border-slate-700 hover:border-slate-500"}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.thumb} alt={item.label} className="w-full h-24 object-contain rounded bg-white mb-1" />
                    <span className="block text-[11px] text-slate-200 leading-tight">{item.label}</span>
                  </button>
                );
              })}
            </div>
            {applying && <p className="mt-2 text-[10px] text-blue-400">Updating video...</p>}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="text-sm font-semibold mb-2">Wearing checklist ({doneCount}/{SCBA_CHECKLIST.length})</h2>
            <ul className="space-y-2">
              {SCBA_CHECKLIST.map((item, i) => (
                <li key={item}>
                  <label className="flex gap-2 text-xs text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={checked[i]} onChange={() => setChecked((c) => c.map((v, j) => (j === i ? !v : v)))} />
                    <span>{item}</span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[10px] text-slate-500">Visual awareness demo only. Content must be replaced with Safety Department approved steps.</p>
          </div>
        </aside>
      </main>
    </div>
  );
}