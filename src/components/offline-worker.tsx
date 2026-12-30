"use client";

import { useEffect } from "react";

const OLD_WORKER_PATH = "/sw.js";
const OFFLINE_WORKER_URL = "/offline-sw.js";

function isOldWorker(worker: ServiceWorker | null): boolean {
  if (worker === null) return false;
  try {
    return new URL(worker.scriptURL, window.location.href).pathname === OLD_WORKER_PATH;
  } catch {
    return false;
  }
}

/** Registers the offline worker unless the old site worker is still in charge of this load. */
export function OfflineWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    const register = async () => {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        const hasOldWorker = registrations.some(
          (registration) =>
            isOldWorker(registration.active) ||
            isOldWorker(registration.waiting) ||
            isOldWorker(registration.installing),
        );
        if (hasOldWorker) return;
        await navigator.serviceWorker.register(OFFLINE_WORKER_URL, { scope: "/" });
      } catch {
        // The site must work without the worker.
      }
    };

    void register();
  }, []);

  return null;
}
