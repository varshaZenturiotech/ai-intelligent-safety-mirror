"use client";

import React, { useRef, useState, useEffect, useCallback } from "react";
import { useCameraLifecycle, type CameraState } from "../hooks/useCameraLifecycle";
import { usePoseLandmarker } from "../hooks/usePoseLandmarker";
import { ThreeOverlay, type ModelDisplayMode, type MotionTelemetry } from "./ThreeOverlay";
import type { TrackingStatus } from "../lib/pose-quality";

function getCameraBadge(state: CameraState) {
  switch (state) {
    case "idle":
      return {
        label: "Camera Off",
        dotColor: "bg-slate-500",
        badgeColor: "bg-slate-800/90 text-slate-300 border-slate-700",
        pulse: false,
      };
    case "requesting":
      return {
        label: "Requesting Camera...",
        dotColor: "bg-amber-400",
        badgeColor: "bg-amber-950/80 text-amber-200 border-amber-700/60",
        pulse: true,
      };
    case "running":
      return {
        label: "Camera Active",
        dotColor: "bg-emerald-400",
        badgeColor: "bg-emerald-950/80 text-emerald-200 border-emerald-700/60",
        pulse: true,
      };
    case "error":
      return {
        label: "Camera Error",
        dotColor: "bg-rose-500",
        badgeColor: "bg-rose-950/80 text-rose-200 border-rose-700/60",
        pulse: false,
      };
  }
}

function getTrackingBadge(status: TrackingStatus) {
  switch (status) {
    case "idle":
      return {
        label: "Tracking Inactive",
        dotColor: "bg-slate-500",
        badgeColor: "bg-slate-800/90 text-slate-400 border-slate-700",
        pulse: false,
      };
    case "model loading":
      return {
        label: "Loading Pose Model...",
        dotColor: "bg-amber-400",
        badgeColor: "bg-amber-950/80 text-amber-200 border-amber-700/60",
        pulse: true,
      };
    case "no pose":
      return {
        label: "No Person In View",
        dotColor: "bg-slate-400",
        badgeColor: "bg-slate-800/90 text-slate-300 border-slate-700",
        pulse: false,
      };
    case "partial/uncertain body":
      return {
        label: "Partial Body Framing",
        dotColor: "bg-amber-400",
        badgeColor: "bg-amber-950/80 text-amber-200 border-amber-700/60",
        pulse: true,
      };
    case "tracking ready":
      return {
        label: "Tracking Ready",
        dotColor: "bg-emerald-400",
        badgeColor: "bg-emerald-950/80 text-emerald-200 border-emerald-700/60",
        pulse: true,
      };
    case "tracking error":
      return {
        label: "Tracking Error",
        dotColor: "bg-rose-500",
        badgeColor: "bg-rose-950/80 text-rose-200 border-rose-700/60",
        pulse: false,
      };
  }
}

export function CameraPreview() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [showSkeleton, setShowSkeleton] = useState<boolean>(true);
  const [show3D, setShow3D] = useState<boolean>(true);
  const [modelMode, setModelMode] = useState<ModelDisplayMode>("helmet");
  const [helmetLoaded, setHelmetLoaded] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [motionTelemetry, setMotionTelemetry] = useState<MotionTelemetry | null>(null);

  const handleModelLoaded = React.useCallback(() => {
    setHelmetLoaded(true);
  }, []);

  const handleWebglError = React.useCallback((err: string) => {
    setWebglError(err);
  }, []);

  const handleMotionTelemetry = React.useCallback((data: MotionTelemetry) => {
    setMotionTelemetry(data);
  }, []);

  const [videoDims, setVideoDims] = useState<{ width: number; height: number } | null>(null);
  const [containerDims, setContainerDims] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const { cameraState, errorMessage, startCamera, stopCamera, streamRef } =
    useCameraLifecycle({ videoRef });

  const isLive = cameraState === "running";

  // Re-attach active stream whenever camera state becomes running to guard against any browser detachment
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (isLive && video && stream) {
      if (video.srcObject !== stream) {
        video.srcObject = stream;
      }
      if (video.paused) {
        video.play().catch((err) => {
          console.warn("Video play exception in CameraPreview:", err);
        });
      }
    }
  }, [isLive, streamRef]);

  const {
    trackingStatus,
    trackingError,
    readiness,
    metrics,
    latestAnchorRef,
    latestHeadAnchorRef,
    latestBodyAnchorRef,
  } = usePoseLandmarker({
    videoRef,
    canvasRef,
    isCameraRunning: isLive,
    showSkeleton,
  });

  // Track container dimensions using ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setContainerDims({ width, height });
      }
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Compute exact aspect-contain dimensions to guarantee video and overlay canvas alignment
  let renderWidth = containerDims.width;
  let renderHeight = containerDims.height;

  if (
    videoDims &&
    videoDims.width > 0 &&
    videoDims.height > 0 &&
    containerDims.width > 0 &&
    containerDims.height > 0
  ) {
    const videoAspect = videoDims.width / videoDims.height;
    const containerAspect = containerDims.width / containerDims.height;

    if (containerAspect > videoAspect) {
      // Container is wider than video -> pillarbox (fit to container height)
      renderHeight = containerDims.height;
      renderWidth = Math.round(containerDims.height * videoAspect);
    } else {
      // Container is taller than video -> letterbox (fit to container width)
      renderWidth = containerDims.width;
      renderHeight = Math.round(containerDims.width / videoAspect);
    }
  }

  // Fullscreen (kiosk) mode: gives the camera view the whole screen
  const [isFullscreen, setIsFullscreen] = useState(false);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }, []);
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.key === "f" || e.key === "F") toggleFullscreen();
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
    };
  }, [toggleFullscreen]);

  const cameraBadge = getCameraBadge(cameraState);
  const trackingBadge = getTrackingBadge(trackingStatus);
  const isPending = cameraState === "requesting";

  return (
    <div className="flex flex-col h-full w-full p-2 sm:p-3 gap-2">
      {/* Header with Title and System Status Badges */}
      <header className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-slate-800">
        <div>
          <h1 className="text-base sm:text-lg font-semibold tracking-tight text-white flex items-center gap-2">
            <span>🛡️</span> AI Intelligent Safety Mirror
          </h1>
          <p className="text-[11px] text-slate-400">
            Phase 5: 3D Safety Helmet Attachment &amp; Head Tracking
          </p>
        </div>

        {/* State Badges */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Camera Status */}
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium backdrop-blur-sm ${cameraBadge.badgeColor}`}
            role="status"
          >
            <span className="relative flex h-2 w-2">
              {cameraBadge.pulse && (
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${cameraBadge.dotColor}`}
                />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${cameraBadge.dotColor}`}
              />
            </span>
            <span>{cameraBadge.label}</span>
          </div>

          {/* Tracking Quality Status */}
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium backdrop-blur-sm ${trackingBadge.badgeColor}`}
            role="status"
          >
            <span className="relative flex h-2 w-2">
              {trackingBadge.pulse && (
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${trackingBadge.dotColor}`}
                />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${trackingBadge.dotColor}`}
              />
            </span>
            <span>{trackingBadge.label}</span>
          </div>
        </div>
      </header>

      {/* Main Viewport Container */}
      <main
        ref={containerRef}
        className="relative flex-1 min-h-0 bg-slate-900/90 rounded-2xl overflow-hidden border border-slate-800 flex items-center justify-center shadow-2xl"
      >
        {/* Aspect-Preserving Visual Layer (Video + Skeleton Canvas + Three.js Canvas Aligned) */}
        <div
          className={`relative transition-opacity duration-300 ${
            isLive ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
          style={{
            width: renderWidth > 0 ? `${renderWidth}px` : "100%",
            height: renderHeight > 0 ? `${renderHeight}px` : "100%",
            // Single mirror transformation on the visual layer ensures video, 2D skeleton,
            // and 3D overlay mirror together synchronously with zero duplicate coordinate inversion
            transform: "scaleX(-1)",
          }}
        >
          {/* Native Webcam Video Element - PERSISTENT SINGLE INSTANCE */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-fill"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setVideoDims({ width: v.videoWidth, height: v.videoHeight });
              }
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setVideoDims({ width: v.videoWidth, height: v.videoHeight });
              }
            }}
            onPlaying={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setVideoDims({ width: v.videoWidth, height: v.videoHeight });
              }
            }}
            aria-label="Webcam feed"
          />

          {/* Transparent 2D MediaPipe Skeleton Canvas Overlay */}
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          />

          {/* Transparent 3D Three.js PPE Overlay (Helmet / Mask / SCBA / Full PPE) */}
          <ThreeOverlay
            width={renderWidth}
            height={renderHeight}
            headAnchorRef={latestHeadAnchorRef}
            bodyAnchorRef={latestBodyAnchorRef}
            shoulderAnchorRef={latestAnchorRef}
            isLive={isLive}
            visible={show3D}
            displayMode={modelMode}
            onModelLoaded={handleModelLoaded}
            onMotionTelemetry={handleMotionTelemetry}
            onError={handleWebglError}
          />
        </div>

        {/* Overlay: Placeholder when Idle */}
        {cameraState === "idle" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-400">
            <div className="w-16 h-16 rounded-full bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-2xl mb-4 text-slate-300">
              📷
            </div>
            <h2 className="text-lg font-medium text-slate-200 mb-1">Webcam Inactive</h2>
            <p className="text-sm max-w-md text-slate-400">
              Click <span className="text-emerald-400 font-medium">Start Camera</span> below to begin.
            </p>
          </div>
        )}

        {/* Overlay: Requesting / Initializing */}
        {isPending && (
          <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center z-10">
            <div className="w-10 h-10 border-3 border-amber-400/30 border-t-amber-400 rounded-full animate-spin mb-4" />
            <h2 className="text-base font-medium text-slate-200 mb-1">
              Initializing Camera...
            </h2>
            <p className="text-xs text-slate-400 max-w-sm">
              Please grant camera permissions if prompted by your browser.
            </p>
          </div>
        )}

        {/* Overlay: Error Display */}
        {(cameraState === "error" || trackingStatus === "tracking error" || webglError) && (
          <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center z-10">
            <div className="w-14 h-14 rounded-full bg-rose-950/60 border border-rose-800/80 flex items-center justify-center text-2xl mb-3 text-rose-300">
              ⚠️
            </div>
            <h2 className="text-base font-semibold text-rose-200 mb-1">
              {cameraState === "error"
                ? "Camera Access Issue"
                : webglError
                ? "3D Rendering Issue"
                : "Landmark Tracking Error"}
            </h2>
            <p className="text-sm text-slate-300 max-w-md mb-4 bg-rose-950/40 p-3 rounded-lg border border-rose-900/50">
              {errorMessage || webglError || trackingError || "An unexpected error occurred."}
            </p>
            {cameraState === "error" && (
              <button
                onClick={startCamera}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-medium border border-slate-700 transition"
              >
                Retry Connection
              </button>
            )}
          </div>
        )}

        {/* Live HUD: Telemetry & Orientation (Unmirrored text) */}
        {isLive && (
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none z-10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono text-slate-300 bg-slate-900/80 px-2.5 py-1 rounded-md border border-slate-700/60 backdrop-blur-xs">
                Inference: {metrics.inferenceTimeMs.toFixed(1)} ms
              </span>
              <span className="text-[11px] font-mono text-slate-300 bg-slate-900/80 px-2.5 py-1 rounded-md border border-slate-700/60 backdrop-blur-xs">
                Processing: {metrics.processingFps} FPS
              </span>
              <span className="text-[11px] text-amber-300 bg-amber-950/70 px-2.5 py-1 rounded-md border border-amber-700/50 backdrop-blur-xs flex items-center gap-1.5 font-mono">
                <span>{motionTelemetry?.isFacingBack ? "🔄" : "🛡️"}</span>
                <span>
                  {motionTelemetry?.isFacingBack
                    ? "360° Rear View (Air Cylinder & Backplate)"
                    : motionTelemetry
                    ? `360° View (Yaw: ${motionTelemetry.yawDeg > 0 ? "+" : ""}${motionTelemetry.yawDeg}°)`
                    : "360° Tracking Active"}
                </span>
              </span>
            </div>

            <div className="text-[11px] text-slate-400/90 bg-slate-900/80 px-2.5 py-1 rounded-md border border-slate-700/60 backdrop-blur-xs">
              Mirrored View
            </div>
          </div>
        )}
        {/* Fullscreen toggle (also: press F) */}
        <button
          type="button"
          onClick={toggleFullscreen}
          className="absolute bottom-3 right-3 z-20 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-600 bg-slate-900/80 text-slate-200 hover:bg-slate-800 backdrop-blur-xs"
          title="Toggle fullscreen (F)"
        >
          {isFullscreen ? "Exit fullscreen" : "⛶ Fullscreen"}
        </button>
      </main>

      {/* Positioning Guidance Banner */}
      {isLive && (
        <section
          className={`flex items-center justify-between px-4 py-1.5 rounded-xl border text-xs sm:text-sm font-medium transition-colors ${
            readiness.overallReady
              ? "bg-emerald-950/50 border-emerald-800/60 text-emerald-200"
              : trackingStatus === "no pose"
              ? "bg-slate-900/60 border-slate-800 text-slate-400"
              : "bg-amber-950/50 border-amber-800/60 text-amber-200"
          }`}
          aria-live="polite"
        >
          <div className="flex items-center gap-2">
            <span>{readiness.overallReady ? "✅" : trackingStatus === "no pose" ? "👤" : "⚠️"}</span>
            <span>{readiness.guidance}</span>
          </div>

          {/* Readiness Segment Checklist */}
          <div className="hidden sm:flex items-center gap-3 text-xs">
            <span className={readiness.head ? "text-emerald-400" : "text-slate-500"}>
              ● Head
            </span>
            <span className={readiness.shoulders ? "text-emerald-400" : "text-slate-500"}>
              ● Torso
            </span>
            <span className={readiness.hips ? "text-emerald-400" : "text-slate-500"}>
              ● Hips
            </span>
            <span className={readiness.knees && readiness.ankles ? "text-emerald-400" : "text-slate-500"}>
              ● Legs
            </span>
          </div>
        </section>
      )}

      {/* Control Bar */}
      <footer className="flex flex-wrap items-center justify-between gap-4 p-4 bg-slate-900/60 border border-slate-800 rounded-xl">
        <div className="flex flex-wrap items-center gap-3">
          {/* Start Button */}
          <button
            onClick={startCamera}
            disabled={isPending || isLive}
            className={`px-5 py-2 rounded-lg font-medium text-sm flex items-center gap-2 transition ${
              isLive || isPending
                ? "bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-800"
                : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/40 active:translate-y-px"
            }`}
          >
            <span>▶</span> Start Camera
          </button>

          {/* Stop Button */}
          <button
            onClick={stopCamera}
            disabled={cameraState === "idle"}
            className={`px-5 py-2 rounded-lg font-medium text-sm flex items-center gap-2 transition ${
              cameraState === "idle"
                ? "bg-slate-800 text-slate-600 cursor-not-allowed border border-slate-800"
                : "bg-slate-800 hover:bg-rose-900/40 hover:text-rose-200 text-slate-200 border border-slate-700 active:translate-y-px"
            }`}
          >
            <span>⏹</span> Stop Camera
          </button>

          {/* Skeleton Overlay Toggle Button */}
          {isLive && (
            <button
              onClick={() => setShowSkeleton((prev) => !prev)}
              className={`px-4 py-2 rounded-lg font-medium text-xs sm:text-sm flex items-center gap-2 border transition ${
                showSkeleton
                  ? "bg-sky-950/60 text-sky-200 border-sky-700/60 hover:bg-sky-900/60"
                  : "bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <span>{showSkeleton ? "👁️" : "🙈"}</span>
              <span>{showSkeleton ? "Skeleton On" : "Skeleton Off"}</span>
            </button>
          )}

          {/* 3D PPE Toggle Button */}
          {isLive && (
            <button
              onClick={() => setShow3D((prev) => !prev)}
              className={`px-4 py-2 rounded-lg font-medium text-xs sm:text-sm flex items-center gap-2 border transition ${
                show3D
                  ? "bg-amber-950/60 text-amber-200 border-amber-700/60 hover:bg-amber-900/60"
                  : "bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <span>{show3D ? "🪖" : "⚪"}</span>
              <span>{show3D ? "3D PPE On" : "3D PPE Off"}</span>
            </button>
          )}

          {/* Equipment Switcher: 3D Safety Helmet vs Shoulder Sphere */}
          {isLive && show3D && (
            <button
              onClick={() => {
                setModelMode((prev) => (prev === "helmet" ? "sphere" : "helmet"));
              }}
              className="px-3.5 py-2 rounded-lg font-medium text-xs sm:text-sm flex items-center gap-2 border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 transition"
              title="Click to toggle between 3D Safety Helmet and Shoulder Sphere anchor"
            >
              <span className="text-slate-400 text-xs">Model:</span>
              <span className="font-semibold text-white">
                {modelMode === "helmet" ? "🪖 Safety Helmet" : "🔮 Shoulder Sphere"}
              </span>
            </button>
          )}
        </div>

        {/* Architecture & Notice */}
        <div className="text-right text-[11px] text-slate-400 max-w-xs sm:max-w-sm">
          <p>3D Safety Helmet: MediaPipe cranial anchoring &amp; head tracking</p>
        </div>
      </footer>
    </div>
  );
}
