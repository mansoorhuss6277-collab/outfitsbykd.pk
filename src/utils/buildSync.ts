const BUILD_ID_STORAGE_KEY = 'obkd_app_build_id';
const RELOADED_FOR_BUILD_KEY = 'obkd_reloaded_for_build';

export const BOOTSTRAP_CACHE_KEY = 'obkd_bootstrap_cache_v1';
export const HOME_CACHE_STORAGE_KEY = 'obkd_home_cache_v1';
export const CACHE_TTL_MS = 10 * 60 * 1000;

export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : 'dev';

export async function clearAllBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister().catch(() => {})));
    }
  } catch {
    // Ignore service worker cleanup errors
  }
  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => {})));
    }
  } catch {
    // Ignore Cache Storage errors
  }
}

export function clearStorefrontDataCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(BOOTSTRAP_CACHE_KEY);
    window.localStorage.removeItem(HOME_CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Runs synchronously before React mounts.
 * If the running bundle has a new build ID compared to the last seen build in localStorage,
 * wipes stale storefront data caches and Cache Storage immediately.
 */
export function syncBuildCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    // Clean up temporary cache-bust query param after a reload
    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.has('_v')) {
      currentUrl.searchParams.delete('_v');
      const cleaned = currentUrl.pathname + currentUrl.search + currentUrl.hash;
      window.history.replaceState(window.history.state, '', cleaned);
    }
  } catch {
    // Ignore URL cleanup errors
  }

  try {
    const prevBuild = window.localStorage.getItem(BUILD_ID_STORAGE_KEY);
    if (prevBuild !== APP_BUILD_ID) {
      clearStorefrontDataCaches();
      window.localStorage.setItem(BUILD_ID_STORAGE_KEY, APP_BUILD_ID);
      void clearAllBrowserCaches();
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Watches /version.json in production so open tabs and mobile bfcache restores
 * detect a newly pushed deployment and refresh cleanly once (never looping).
 */
export function startBuildVersionWatcher(): void {
  if (typeof window === 'undefined' || !import.meta.env.PROD || APP_BUILD_ID === 'dev') {
    return;
  }

  let checking = false;
  let lastCheckAt = 0;

  const checkForNewBuild = async (force = false) => {
    if (checking) return;
    const now = Date.now();
    if (!force && now - lastCheckAt < 30_000) return;
    checking = true;
    lastCheckAt = now;
    try {
      const res = await fetch(`/version.json?_t=${now}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      });
      if (!res.ok) return;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('json')) return;
      const data = await res.json();
      const remoteBuildId = typeof data?.buildId === 'string' ? data.buildId.trim() : '';
      if (!remoteBuildId || remoteBuildId === APP_BUILD_ID) return;

      // Guard against reload loops if a proxy temporarily serves mixed assets
      try {
        if (window.sessionStorage.getItem(RELOADED_FOR_BUILD_KEY) === remoteBuildId) {
          return;
        }
        window.sessionStorage.setItem(RELOADED_FOR_BUILD_KEY, remoteBuildId);
      } catch {
        // Ignore sessionStorage errors
      }

      clearStorefrontDataCaches();
      await clearAllBrowserCaches();

      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('_v', remoteBuildId);
      window.location.replace(nextUrl.toString());
    } catch {
      // Ignore transient offline errors
    } finally {
      checking = false;
    }
  };

  window.addEventListener(
    'load',
    () => {
      window.setTimeout(() => {
        void checkForNewBuild(true);
      }, 1800);
    },
    { once: true }
  );

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForNewBuild(false);
    }
  });

  window.addEventListener('online', () => {
    void checkForNewBuild(true);
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      void checkForNewBuild(true);
    }
  });
}
