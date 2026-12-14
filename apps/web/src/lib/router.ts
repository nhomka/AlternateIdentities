/** A tiny History-API router: the app has only two routes (see ADR 0001). */
import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  window.addEventListener("popstate", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("popstate", cb);
  };
}

export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  if (opts.replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  for (const cb of listeners) cb();
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => location.pathname);
}

export type Route = { name: "home" } | { name: "room"; code: string };

export function matchRoute(pathname: string): Route {
  const m = pathname.match(/^\/r\/([A-Za-z]+)\/?$/);
  if (m?.[1]) return { name: "room", code: m[1].toUpperCase() };
  return { name: "home" };
}
