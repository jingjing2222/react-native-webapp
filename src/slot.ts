import { useLayoutEffect, useState } from 'react';
import type { Runtime, Target } from './core/types';

export type Slot = { name: string; active: boolean };
export type Standby = { discard: () => void };

export function slotName(name: string) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9._-]{1,128}$/.test(name))
    throw new Error(
      'A WebView slot needs 1–128 letters, digits, dots, underscores or dashes.',
    );
  return name;
}

// A WKWebView is built with a configuration that cannot be replaced in place.
// Also keep Android's message bridge stable across the first navigation.
export function slotKey(name: string, target: Target, props: Record<string, unknown>) {
  return JSON.stringify([
    name,
    target.key,
    target.displayURL,
    props.messagingEnabled,
    props.javaScriptEnabled,
    props.javaScriptCanOpenWindowsAutomatically,
    props.limitsNavigationsToAppBoundDomains,
    props.fraudulentWebsiteWarningEnabled,
    props.allowUniversalAccessFromFileURLs,
    props.allowFileAccessFromFileURLs,
    props.useSharedProcessPool,
    props.cacheEnabled,
    props.sharedCookiesEnabled,
    props.textInteractionEnabled,
    props.contentMode,
    props.dataDetectorTypes,
    props.allowsAirPlayForMediaPlayback,
    props.allowsInlineMediaPlayback,
    props.allowsPictureInPictureMediaPlayback,
    props.mediaPlaybackRequiresUserAction,
    props.applicationNameForUserAgent,
  ]);
}

let nextToken = 0;

// Only a committed, inactive slot can claim a reservation. Notifications are
// hints, so a delayed event always reads the current native state.
export function useWarmSlot(runtime: Runtime, { name, active }: Slot) {
  const [standby, setStandby] = useState<Standby | null>(null);
  useLayoutEffect(() => {
    if (active) {
      runtime.cancelViewWarmup?.(name);
      setStandby(null);
      return;
    }
    if (!runtime.onWarmupChanged || !runtime.claimViewWarmup) return;
    const token = String(++nextToken);
    let live = true;
    let claimed: Standby | null = null;
    const sync = () => {
      if (!live) return;
      if (!runtime.claimViewWarmup!(name, token)) claimed = null;
      else if (!claimed) {
        const reservation = {
          discard() {
            // A delayed renderer exit must not cancel a newer blank host.
            if (!live || claimed !== reservation) return;
            claimed = null;
            setStandby(null);
            runtime.cancelViewWarmup?.(name);
          },
        };
        claimed = reservation;
      }
      setStandby(claimed);
    };
    const subscription = runtime.onWarmupChanged(sync);
    sync();
    return () => {
      live = false;
      subscription.remove();
      runtime.releaseViewWarmup?.(token);
    };
  }, [runtime, name, active]);
  return active ? null : standby;
}
