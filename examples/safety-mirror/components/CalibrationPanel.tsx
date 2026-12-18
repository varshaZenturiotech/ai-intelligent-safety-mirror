"use client";

import React from "react";
import type { HelmetCalibration } from "../lib/helmet-fit";
import type { MotionTelemetry } from "./ThreeOverlay";

interface CalibrationPanelProps {
  calibration: HelmetCalibration;
  onChange: (updated: HelmetCalibration) => void;
  onReset: () => void;
  telemetry: MotionTelemetry | null;
  isOpen: boolean;
  onClose: () => void;
}

export function CalibrationPanel({
  calibration,
  onChange,
  onReset,
  telemetry,
  isOpen,
  onClose,
}: CalibrationPanelProps) {
  if (!isOpen) return null;

  const update = <K extends keyof HelmetCalibration>(
    key: K,
    val: HelmetCalibration[K]
  ) => {
    onChange({ ...calibration, [key]: val });
  };

  return (
    <div className="absolute top-14 right-4 z-30 w-84 sm:w-96 max-h-[85%] bg-slate-900/95 border border-slate-700/80 rounded-2xl shadow-2xl backdrop-blur-md flex flex-col overflow-hidden text-slate-200">
      {/* Panel Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-950/60">
        <div className="flex items-center gap-2">
          <span className="text-base">🎛️</span>
          <h2 className="text-sm font-semibold text-white">Calibration &amp; Motion Testing</h2>
        </div>
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-white p-1 rounded-md transition text-xs"
          aria-label="Close calibration panel"
        >
          ✕
        </button>
      </div>

      <div className="overflow-y-auto p-4 space-y-4 text-xs">
        {/* Live Motion Diagnostics Card */}
        <div className="p-3 bg-slate-950/70 rounded-xl border border-slate-800">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-slate-300 uppercase tracking-wider text-[10px]">
              Live 5-DOF Motion Telemetry
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-mono">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Tracking Active
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center font-mono">
            <div className="p-1.5 bg-slate-900/80 rounded-lg border border-slate-800">
              <div className="text-[10px] text-slate-400">Roll (Tilt)</div>
              <div className="text-sm font-bold text-cyan-300">
                {telemetry ? `${telemetry.rollDeg > 0 ? "+" : ""}${telemetry.rollDeg}°` : "0.0°"}
              </div>
            </div>
            <div className="p-1.5 bg-slate-900/80 rounded-lg border border-slate-800">
              <div className="text-[10px] text-slate-400">Yaw (Turn)</div>
              <div className="text-sm font-bold text-amber-300">
                {telemetry ? `${telemetry.yawDeg > 0 ? "+" : ""}${telemetry.yawDeg}°` : "0.0°"}
              </div>
            </div>
            <div className="p-1.5 bg-slate-900/80 rounded-lg border border-slate-800">
              <div className="text-[10px] text-slate-400">Pitch (Nod)</div>
              <div className="text-sm font-bold text-emerald-300">
                {telemetry ? `${telemetry.pitchDeg > 0 ? "+" : ""}${telemetry.pitchDeg}°` : "0.0°"}
              </div>
            </div>
          </div>

          <div className="mt-2 flex justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
            <span>
              Head Width: <strong className="text-slate-200">{telemetry?.headWidthPx || 0}px</strong>
            </span>
            <span>
              Scale Factor: <strong className="text-slate-200">{telemetry?.scaleFactor || 0}</strong>
            </span>
          </div>
        </div>

        {/* 1. Placement & Fit */}
        <div className="space-y-3">
          <h3 className="font-semibold text-slate-300 text-xs flex items-center gap-1.5">
            <span>📏</span> Placement &amp; Cranial Fit
          </h3>

          {/* Vertical Offset */}
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-300">Vertical Brow Offset</span>
              <span className="font-mono text-amber-300">
                {calibration.verticalOffsetPx > 0 ? `+${calibration.verticalOffsetPx}` : calibration.verticalOffsetPx} px
              </span>
            </div>
            <input
              type="range"
              min="-40"
              max="30"
              step="1"
              value={calibration.verticalOffsetPx}
              onChange={(e) => update("verticalOffsetPx", Number(e.target.value))}
              className="w-full accent-amber-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
              <span>Lower (onto brow)</span>
              <span>Raise (up)</span>
            </div>
          </div>

          {/* Scale Multiplier */}
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-300">Helmet Shell Scale</span>
              <span className="font-mono text-amber-300">{calibration.scaleMultiplier.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min="0.85"
              max="1.40"
              step="0.01"
              value={calibration.scaleMultiplier}
              onChange={(e) => update("scaleMultiplier", Number(e.target.value))}
              className="w-full accent-amber-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
              <span>Snug (compact)</span>
              <span>Protective (wider shell)</span>
            </div>
          </div>

          {/* Base Pitch */}
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-300">Base Visor Pitch</span>
              <span className="font-mono text-amber-300">
                {calibration.pitchDeg > 0 ? `+${calibration.pitchDeg}` : calibration.pitchDeg}°
              </span>
            </div>
            <input
              type="range"
              min="-18"
              max="12"
              step="1"
              value={calibration.pitchDeg}
              onChange={(e) => update("pitchDeg", Number(e.target.value))}
              className="w-full accent-amber-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
              <span>Tip brim down</span>
              <span>Tip brim up</span>
            </div>
          </div>
        </div>

        {/* 2. Motion Tracking Dynamics */}
        <div className="space-y-3 pt-2 border-t border-slate-800">
          <h3 className="font-semibold text-slate-300 text-xs flex items-center gap-1.5">
            <span>🏎️</span> Motion Tracking &amp; Smoothing
          </h3>

          {/* Smoothing Constant */}
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-300">Motion Smoothing Filter (τ)</span>
              <span className="font-mono text-cyan-300">{calibration.smoothingTauMs} ms</span>
            </div>
            <input
              type="range"
              min="20"
              max="150"
              step="5"
              value={calibration.smoothingTauMs}
              onChange={(e) => update("smoothingTauMs", Number(e.target.value))}
              className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
              <span>Snappy / Low latency</span>
              <span>Silky / Zero jitter</span>
            </div>
          </div>

          {/* Dynamic Yaw Toggle & Sensitivity */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="enableYawToggle" className="text-slate-300 text-[11px] flex items-center gap-1.5 cursor-pointer">
                <input
                  id="enableYawToggle"
                  type="checkbox"
                  checked={calibration.enableYaw}
                  onChange={(e) => update("enableYaw", e.target.checked)}
                  className="rounded bg-slate-800 border-slate-700 text-amber-500 focus:ring-0 cursor-pointer"
                />
                <span>Dynamic Head Yaw (Turn Left/Right)</span>
              </label>
              {calibration.enableYaw && (
                <span className="font-mono text-amber-300 text-[11px]">{calibration.yawSensitivity.toFixed(1)}x</span>
              )}
            </div>

            {calibration.enableYaw && (
              <input
                type="range"
                min="0.5"
                max="2.0"
                step="0.1"
                value={calibration.yawSensitivity}
                onChange={(e) => update("yawSensitivity", Number(e.target.value))}
                className="w-full accent-amber-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
            )}
          </div>

          {/* Dynamic Pitch Toggle */}
          <div className="flex items-center justify-between pt-1">
            <label htmlFor="enablePitchToggle" className="text-slate-300 text-[11px] flex items-center gap-1.5 cursor-pointer">
              <input
                id="enablePitchToggle"
                type="checkbox"
                checked={calibration.enablePitch}
                onChange={(e) => update("enablePitch", e.target.checked)}
                className="rounded bg-slate-800 border-slate-700 text-amber-500 focus:ring-0 cursor-pointer"
              />
              <span>Dynamic Head Pitch (Nod Up/Down)</span>
            </label>
            <span className="text-[10px] text-slate-400">
              {calibration.enablePitch ? "Active" : "Off"}
            </span>
          </div>
        </div>

        {/* Motion Testing Checklist */}
        <div className="p-2.5 bg-slate-950/40 rounded-xl border border-slate-800/80 text-[11px] space-y-1 text-slate-400">
          <div className="font-semibold text-slate-300 text-[10px] uppercase tracking-wide">
            Motion Verification Cues
          </div>
          <div>• <strong>Tilt head sideways:</strong> check roll tracking &amp; ear alignment</div>
          <div>• <strong>Turn face 30° left/right:</strong> observe 3D yaw response</div>
          <div>• <strong>Nod up &amp; down:</strong> observe pitch &amp; brim perspective</div>
          <div>• <strong>Step closer / farther:</strong> verify distance-based scaling</div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="p-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2">
        <button
          onClick={onReset}
          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium border border-slate-700 transition"
        >
          Reset to Defaults
        </button>
        <button
          onClick={onClose}
          className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-medium shadow-sm transition"
        >
          Done
        </button>
      </div>
    </div>
  );
}
