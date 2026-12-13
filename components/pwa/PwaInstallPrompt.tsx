"use client";

import React, { useState, useEffect } from "react";
import { Download, X } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function PwaInstallPrompt() {
  const [mounted, setMounted] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    setMounted(true);
    // 1. Register Service Worker
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch((err) => {
          console.warn("[PWA] Service Worker registration failed:", err);
        });
    }

    // 2. Check if already installed
    if (
      typeof window !== "undefined" &&
      (window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as any).standalone)
    ) {
      setIsInstalled(true);
      return;
    }

    // 3. Listen for beforeinstallprompt event
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      (window as any).__tasq_pwa_prompt = e;
      // Check if user dismissed previously in this session
      const dismissed = sessionStorage.getItem("tasq_pwa_dismissed");
      if (!dismissed) {
        setIsVisible(true);
      }
    };

    const handleCustomOpen = () => {
      setIsVisible(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("open-pwa-install", handleCustomOpen);

    // 4. Listen for appinstalled event
    window.addEventListener("appinstalled", () => {
      setIsInstalled(true);
      setIsVisible(false);
      setDeferredPrompt(null);
    });

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("open-pwa-install", handleCustomOpen);
    };
  }, []);

  const [showManualHint, setShowManualHint] = useState(false);

  const handleInstallClick = async () => {
    const promptEvent =
      deferredPrompt ||
      (typeof window !== "undefined"
        ? (window as any).__tasq_pwa_prompt
        : null);
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === "accepted") {
          setIsInstalled(true);
        }
      } catch {
        // Ignore cancelled prompt
      }
      setIsVisible(false);
      setDeferredPrompt(null);
    } else {
      setShowManualHint(true);
    }
  };

  const handleDismiss = () => {
    setIsVisible(false);
    sessionStorage.setItem("tasq_pwa_dismissed", "true");
  };

  if (!mounted || isInstalled || !isVisible) {
    return null;
  }

  return (
    <div className="animate-fade-in fixed bottom-5 right-5 z-50 mx-4 flex w-full max-w-sm items-start gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:mx-0">
      <div className="flex flex-shrink-0 items-center justify-center pt-0.5">
        <Logo variant="mark" size="sm" href="" />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between">
          <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
            <span>Install TASQ-ONE</span>
            <span className="py-0.2 rounded bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">
              PWA
            </span>
          </h4>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install prompt"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
          Install the desktop/mobile app for offline task viewing and fast
          navigation.
        </p>

        {showManualHint ? (
          <div className="mt-2 space-y-2 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
            <p className="font-semibold text-slate-800 dark:text-white">How to install:</p>
            <p>• Chrome / Edge: Click Install icon in address bar</p>
            <p>• iOS Safari: Share → &quot;Add to Home Screen&quot;</p>
            <p>• Android: Browser menu → &quot;Install app&quot;</p>
            <button
              type="button"
              onClick={handleDismiss}
              className="mt-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              Got it
            </button>
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={handleInstallClick}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-primary/25 transition hover:bg-primary-700"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install App</span>
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            >
              Not now
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
