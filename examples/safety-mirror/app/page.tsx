"use client";

import dynamic from "next/dynamic";

const CameraPreview = dynamic(
  () => import("../components/CameraPreview").then((mod) => mod.CameraPreview),
  {
    ssr: false,
    loading: () => (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-950 text-slate-400 text-sm">
        Initializing Safety Mirror...
      </div>
    ),
  }
);

export default function SafetyMirrorPage() {
  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-950">
      <CameraPreview />
    </div>
  );
}
