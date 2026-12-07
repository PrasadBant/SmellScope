import { useCallback, useEffect, useRef } from "react";

export interface RequestTicket {
  /** Pass to api calls; aborted when a newer request begins or the component unmounts. */
  signal: AbortSignal;
  /** True only while this is still the newest request and nothing aborted it. Check before every state update. */
  isCurrent: () => boolean;
}

/**
 * Stale-response protection for one logical request slot (e.g. "the dataset being viewed").
 *
 * `begin()` aborts the previous request in the slot and returns a ticket for the new one. Aborting only stops the
 * browser waiting for a response; it does not stop any computation already running on the server. A response that
 * still arrives after being superseded is ignored through `isCurrent()`, so out-of-order replies, navigation and
 * unmounts can never write an older selection's data into the screen.
 */
export function useRequestGuard(): () => RequestTicket {
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  return useCallback(() => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    return {
      signal: controller.signal,
      isCurrent: () => current.current === controller && !controller.signal.aborted,
    };
  }, []);
}

export const isAbortError = (e: unknown): boolean =>
  !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";
