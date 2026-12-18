"use client";

import { useState, useCallback, useRef, useEffect } from "react";

export type CameraState = "idle" | "requesting" | "running" | "error";

interface UseCameraLifecycleOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
}

export function useCameraLifecycle({ videoRef }: UseCameraLifecycleOptions) {
  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Monotonic generation counter to guard against late/obsolete getUserMedia resolution
  const generationRef = useRef<number>(0);

  // Stream reference - single owner of the active camera stream
  const activeStreamRef = useRef<MediaStream | null>(null);

  // Internal helper to stop all tracks of a stream
  const stopStreamTracks = (stream: MediaStream | null) => {
    if (!stream) return;
    try {
      const tracks = stream.getTracks();
      for (const track of tracks) {
        track.stop();
      }
    } catch (e) {
      console.warn("Error stopping stream tracks:", e);
    }
  };

  const startCamera = useCallback(async () => {
    // Prevent duplicate camera requests while already requesting or running
    if (cameraState === "requesting" || cameraState === "running") {
      return;
    }

    // Increment generation token to invalidate any previous/pending requests
    const thisGen = ++generationRef.current;

    setCameraState("requesting");
    setErrorMessage(null);

    // Stop any stale active stream before starting a new one
    if (activeStreamRef.current) {
      stopStreamTracks(activeStreamRef.current);
      activeStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    try {
      // Audio explicitly disabled. Video requests user-facing camera with ideal HD dimensions
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });

      // If user stopped or component unmounted while getUserMedia was pending,
      // thisGen will NOT match generationRef.current.
      if (thisGen !== generationRef.current) {
        // Late resolution of an obsolete request: immediately stop all tracks and discard
        stopStreamTracks(stream);
        return;
      }

      activeStreamRef.current = stream;

      const videoEl = videoRef.current;
      if (!videoEl) {
        // Video element not available (e.g. unmounted)
        stopStreamTracks(stream);
        activeStreamRef.current = null;
        return;
      }

      videoEl.srcObject = stream;

      // Handle video.play() failure gracefully
      try {
        await videoEl.play();
      } catch (playErr) {
        // Check generation again in case something changed while waiting for play()
        if (thisGen !== generationRef.current) {
          stopStreamTracks(stream);
          activeStreamRef.current = null;
          return;
        }

        // Handle AbortError / NotAllowedError if play interrupted or rejected
        const isAbort = playErr instanceof DOMException && playErr.name === "AbortError";
        if (!isAbort) {
          console.error("Video play() failed:", playErr);
          stopStreamTracks(stream);
          activeStreamRef.current = null;
          videoEl.srcObject = null;
          setErrorMessage("Failed to start video playback. Please click Start again.");
          setCameraState("error");
          return;
        }
      }

      // Check generation one final time
      if (thisGen !== generationRef.current) {
        stopStreamTracks(stream);
        activeStreamRef.current = null;
        if (videoRef.current) {
          videoRef.current.srcObject = null;
        }
        return;
      }

      setCameraState("running");
    } catch (err) {
      // If obsolete request, ignore rejection
      if (thisGen !== generationRef.current) {
        return;
      }

      // Clean up any partial state
      if (activeStreamRef.current) {
        stopStreamTracks(activeStreamRef.current);
        activeStreamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }

      // Map browser errors to clear, human-readable messages
      let friendlyMessage = "Failed to access webcam. Please check your device and try again.";
      if (err instanceof DOMException || (err && typeof err === "object" && "name" in err)) {
        const errorName = (err as DOMException).name;
        switch (errorName) {
          case "NotAllowedError":
          case "PermissionDeniedError":
            friendlyMessage = "Camera access denied. Please allow webcam permissions in your browser address bar.";
            break;
          case "NotFoundError":
          case "DevicesNotFoundError":
            friendlyMessage = "No camera found on this device. Please connect a webcam and try again.";
            break;
          case "NotReadableError":
          case "TrackStartError":
            friendlyMessage = "Camera is already in use by another application or OS service.";
            break;
          case "OverconstrainedError":
            friendlyMessage = "The connected camera does not meet the requested video constraints.";
            break;
          default:
            friendlyMessage = (err as Error).message || friendlyMessage;
        }
      } else if (err instanceof Error) {
        friendlyMessage = err.message;
      }

      setErrorMessage(friendlyMessage);
      setCameraState("error");
    }
  }, [cameraState, videoRef]);

  const stopCamera = useCallback(() => {
    // Invalidate any in-flight getUserMedia requests
    generationRef.current++;

    if (activeStreamRef.current) {
      stopStreamTracks(activeStreamRef.current);
      activeStreamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraState("idle");
    setErrorMessage(null);
  }, [videoRef]);

  // Clean up on unmount or React development remounts
  useEffect(() => {
    return () => {
      // Invalidate any pending request
      generationRef.current++;
      if (activeStreamRef.current) {
        stopStreamTracks(activeStreamRef.current);
        activeStreamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [videoRef]);

  return {
    cameraState,
    errorMessage,
    startCamera,
    stopCamera,
    streamRef: activeStreamRef,
  };
}
