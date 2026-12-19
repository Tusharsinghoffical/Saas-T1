"use client";

import React, { useState } from "react";
import { Loader2, Lock } from "lucide-react";

interface FeatureDisabledCardProps {
  title: string;
  flagKey: string;
  secondaryFlagKey?: string;
  canEnable?: boolean;
  onEnabled?: () => Promise<void> | void;
  icon?: React.ReactNode;
}

export function FeatureDisabledCard({
  title,
  flagKey,
  secondaryFlagKey,
  canEnable = false,
  onEnabled,
  icon,
}: FeatureDisabledCardProps) {
  const [enabling, setEnabling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleTurnOn = async () => {
    setEnabling(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/org/features", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flagKey, enabled: true }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setError(json?.error || "Could not turn on this feature. Please try again.");
        return;
      }

      if (secondaryFlagKey) {
        await fetch("/api/v1/org/features", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ flagKey: secondaryFlagKey, enabled: true }),
        }).catch(() => {});
      }

      if (onEnabled) {
        await onEnabled();
      }
    } catch {
      setError("Could not turn on this feature. Please try again.");
    } finally {
      setEnabling(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-amber-900 dark:text-amber-100">
      <div className="flex items-center gap-3">
        {icon ?? <Lock className="h-6 w-6 text-amber-500" />}
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      <p className="mt-2 text-sm opacity-90">
        {canEnable
          ? "This feature is turned off right now. Click below to turn it on for your whole team."
          : "This feature is turned off right now. Ask your admin to turn it on."}
      </p>
      {error && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-300">{error}</p>
      )}
      {canEnable && (
        <button
          type="button"
          onClick={handleTurnOn}
          disabled={enabling}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-amber-400 disabled:opacity-60"
        >
          {enabling && <Loader2 className="h-4 w-4 animate-spin" />}
          {enabling ? "Turning on..." : "Turn On Now"}
        </button>
      )}
    </div>
  );
}
