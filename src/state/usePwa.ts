import { useCallback, useEffect, useRef, useState } from 'react';
import { detectIosSafari, detectStandaloneDisplayMode } from '../services/pwa';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export interface UsePwaOptions {
  onUpdateReady?: () => void;
  onBackOnline?: () => void;
  onInstalled?: () => void;
}

export interface PwaState {
  isOnline: boolean;
  isStandalone: boolean;
  canInstall: boolean;
  isIosSafari: boolean;
  installPrompting: boolean;
  swRegistered: boolean;
  updateReady: boolean;
  checkingUpdate: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  applyUpdate: () => void;
  checkForUpdate: () => Promise<'updated' | 'up_to_date' | 'unavailable'>;
}

const UPDATE_CHECK_THROTTLE_MS = 15 * 60 * 1000;

export function usePwa({ onUpdateReady, onBackOnline, onInstalled }: UsePwaOptions = {}): PwaState {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandaloneDisplayMode());
  const [isIosSafari] = useState<boolean>(() => detectIosSafari());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installPrompting, setInstallPrompting] = useState(false);
  const [swRegistered, setSwRegistered] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const lastUpdateCheckRef = useRef<number>(0);
  const updateNotifiedRef = useRef<boolean>(false);
  const wasOfflineRef = useRef<boolean>(false);
  const expectingReloadRef = useRef<boolean>(false);
  const reloadingRef = useRef<boolean>(false);

  const onUpdateReadyRef = useRef(onUpdateReady);
  onUpdateReadyRef.current = onUpdateReady;
  const onBackOnlineRef = useRef(onBackOnline);
  onBackOnlineRef.current = onBackOnline;
  const onInstalledRef = useRef(onInstalled);
  onInstalledRef.current = onInstalled;

  // Online / offline listeners
  useEffect(() => {
    const handleOffline = () => {
      wasOfflineRef.current = true;
      setIsOnline(false);
    };
    const handleOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        onBackOnlineRef.current?.();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Display mode + install prompt listeners
  useEffect(() => {
    const standaloneQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;

    const updateStandalone = () => {
      const standalone = detectStandaloneDisplayMode();
      setIsStandalone(standalone);
      if (standalone) {
        setDeferredPrompt(null);
      }
    };

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      if (detectStandaloneDisplayMode()) return;
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      onInstalledRef.current?.();
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    standaloneQuery?.addEventListener?.('change', updateStandalone);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      standaloneQuery?.removeEventListener?.('change', updateStandalone);
    };
  }, []);

  // Production Service Worker registration & update lifecycle
  useEffect(() => {
    if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    let cancelled = false;

    const markUpdateReady = (worker: ServiceWorker | null) => {
      if (!worker || cancelled) return;
      waitingWorkerRef.current = worker;
      setUpdateReady(true);
      if (!updateNotifiedRef.current) {
        updateNotifiedRef.current = true;
        onUpdateReadyRef.current?.();
      }
    };

    const trackInstalling = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          markUpdateReady(worker);
        }
      });
    };

    const handleControllerChange = () => {
      if (!expectingReloadRef.current || reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    const registerSw = async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        if (cancelled) return;
        registrationRef.current = reg;
        lastUpdateCheckRef.current = Date.now();
        setSwRegistered(true);

        if (reg.waiting && navigator.serviceWorker.controller) {
          markUpdateReady(reg.waiting);
        }

        if (reg.installing) {
          trackInstalling(reg.installing);
        }

        reg.addEventListener('updatefound', () => {
          trackInstalling(reg.installing);
        });
      } catch {
        // Registration can fail in private browsing or restricted contexts; degrade silently
      }
    };

    const onLoad = () => {
      void registerSw();
    };

    if (document.readyState === 'complete') {
      void registerSw();
    } else {
      window.addEventListener('load', onLoad, { once: true });
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const reg = registrationRef.current;
      if (!reg || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastUpdateCheckRef.current < UPDATE_CHECK_THROTTLE_MS) return;
      lastUpdateCheckRef.current = now;
      void reg.update().catch(() => {});
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener('load', onLoad);
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    setInstallPrompting(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return choice.outcome;
    } catch {
      return 'unavailable';
    } finally {
      setInstallPrompting(false);
    }
  }, [deferredPrompt]);

  const applyUpdate = useCallback(() => {
    const waiting = waitingWorkerRef.current ?? registrationRef.current?.waiting ?? null;
    if (waiting) {
      expectingReloadRef.current = true;
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  }, []);

  const checkForUpdate = useCallback(async (): Promise<'updated' | 'up_to_date' | 'unavailable'> => {
    const reg = registrationRef.current;
    if (!reg) return 'unavailable';
    setCheckingUpdate(true);
    try {
      lastUpdateCheckRef.current = Date.now();
      await reg.update();
      if (reg.waiting && navigator.serviceWorker.controller) {
        waitingWorkerRef.current = reg.waiting;
        setUpdateReady(true);
        return 'updated';
      }
      return 'up_to_date';
    } catch {
      return 'unavailable';
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  return {
    isOnline,
    isStandalone,
    canInstall: Boolean(deferredPrompt) && !isStandalone,
    isIosSafari: isIosSafari && !isStandalone,
    installPrompting,
    swRegistered,
    updateReady,
    checkingUpdate,
    promptInstall,
    applyUpdate,
    checkForUpdate,
  };
}
