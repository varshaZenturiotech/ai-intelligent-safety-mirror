"use client";

import { useState, useCallback, useRef } from "react";
import type { ConnectionStatus } from "./useDecartRealtime";

const IKAWN_SDK_URL = "https://api.ikawn.com/sdk/mirror.js";
const IKAWN_MAX_PROMPT_LENGTH = 1000;

interface IkawnLiveSession {
  set: (update: { referenceImage?: Blob; prompt?: string }) => Promise<void>;
  disconnect: () => Promise<void> | void;
}

interface IkawnMirrorClient {
  connect: (
    camera: MediaStream,
    options: {
      capability: "tryon";
      referenceImage?: Blob;
      prompt?: string;
      signal?: AbortSignal;
      onRemoteStream: (stream: MediaStream) => void;
    }
  ) => Promise<IkawnLiveSession>;
}

interface IkawnMirrorModule {
  prepareMirrorRuntime: () => Promise<void>;
  createMirrorClient: (config: {
    sessionProvider: (params: { capability?: string; queue?: unknown }) => Promise<unknown>;
    onQueue?: (info: { position?: number; status?: string }) => void;
    onError?: (err: Error) => void;
  }) => IkawnMirrorClient;
}

export interface IkawnClientAdapter {
  setImage: (blob: Blob, opts?: { prompt?: string; enhance?: boolean }) => Promise<void>;
  disconnect: () => void;
}

interface ConnectOptions {
  stream: MediaStream;
  prompt?: string;
  referenceImage?: Blob;
  onRemoteStream: (stream: MediaStream) => void;
}

let sdkPromise: Promise<IkawnMirrorModule> | null = null;

async function loadIkawnSdk(): Promise<IkawnMirrorModule> {
  if (!sdkPromise) {
    sdkPromise = (
      import(/* webpackIgnore: true */ IKAWN_SDK_URL) as Promise<IkawnMirrorModule>
    ).then(async (mod) => {
      if (typeof mod.prepareMirrorRuntime === "function") {
        await mod.prepareMirrorRuntime();
      }
      return mod;
    }).catch((err) => {
      sdkPromise = null;
      throw err;
    });
  }
  return sdkPromise;
}

export function useIkawnRealtime() {
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [queuePosition, setQueuePosition] = useState<number | null>(null);
  const [queueStatus, setQueueStatus] = useState<string | null>(null);
  const clientRef = useRef<IkawnClientAdapter | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const connect = useCallback(async (options: ConnectOptions) => {
    const { stream, prompt, referenceImage, onRemoteStream } = options;
    setStatus("connecting");
    setError(null);
    setQueuePosition(null);
    setQueueStatus(null);

    const abortController = new AbortController();
    abortRef.current = abortController;

    try {
      const { createMirrorClient } = await loadIkawnSdk();
      if (abortController.signal.aborted) return null;

      const requestKey = crypto.randomUUID();

      const mirror = createMirrorClient({
        sessionProvider: async ({ capability, queue }) => {
          const response = await fetch("/api/ikawn/session", {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": requestKey,
            },
            body: JSON.stringify({
              capability: capability ?? "tryon",
              ...(queue !== undefined ? { queue } : {}),
            }),
            cache: "no-store",
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) {
            const msg =
              data && typeof data === "object" && "error" in data && typeof data.error === "string"
                ? data.error
                : `iKawn session request failed (${response.status}). Is IKAWN_API_KEY set in .env.local?`;
            throw new Error(msg);
          }
          return data;
        },
        onQueue: ({ position, status: qStatus }) => {
          if (qStatus === "admitted") {
            setQueuePosition(null);
            setQueueStatus(null);
          } else {
            setQueuePosition(typeof position === "number" ? position : null);
            setQueueStatus(qStatus ?? "waiting");
          }
        },
        onError: (err) => {
          setError(err.message);
          setStatus("error");
        },
      });

      const truncatedPrompt = prompt ? prompt.slice(0, IKAWN_MAX_PROMPT_LENGTH) : undefined;

      const live = await mirror.connect(stream, {
        capability: "tryon",
        ...(referenceImage ? { referenceImage } : {}),
        ...(truncatedPrompt ? { prompt: truncatedPrompt } : {}),
        signal: abortController.signal,
        onRemoteStream: (remote) => {
          setQueuePosition(null);
          setQueueStatus(null);
          setStatus("connected");
          onRemoteStream(remote);
        },
      });

      if (abortController.signal.aborted) {
        await live.disconnect();
        return null;
      }

      const adapter: IkawnClientAdapter = {
        setImage: async (blob: Blob, opts?: { prompt?: string; enhance?: boolean }) => {
          const update: { referenceImage?: Blob; prompt?: string } = {
            referenceImage: blob,
          };
          if (opts?.prompt !== undefined) {
            update.prompt = opts.prompt.slice(0, IKAWN_MAX_PROMPT_LENGTH);
          }
          await live.set(update);
        },
        disconnect: () => {
          void live.disconnect();
        },
      };

      clientRef.current = adapter;
      setQueuePosition(null);
      setQueueStatus(null);
      setStatus("connected");
      return adapter;
    } catch (err) {
      if (abortController.signal.aborted) {
        return null;
      }
      const msg = err instanceof Error ? err.message : "iKawn connection failed";
      setError(msg);
      setStatus("error");
      return null;
    }
  }, []);

  const disconnect = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (clientRef.current) {
      clientRef.current.disconnect();
      clientRef.current = null;
    }
    setQueuePosition(null);
    setQueueStatus(null);
    setStatus("disconnected");
  }, []);

  return {
    status,
    error,
    queuePosition,
    queueStatus,
    connect,
    disconnect,
    clientRef,
  };
}
