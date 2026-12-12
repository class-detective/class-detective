export const FRIENDS_CHANGED = "class-detective:friends-changed";
export const PLANS_CHANGED = "class-detective:plans-changed";
export const TRANSCRIPT_CHANGED = "class-detective:transcript-changed";
export const PROFILE_CHANGED = "class-detective:profile-changed";
export const FRIEND_COUNT_CHANGED = "class-detective:friend-count-changed";
export const SHARING_CHANGED = "class-detective:sharing-changed";
export const SOCIAL_REFRESH_MS = 30_000;
export const COURSE_FRIEND_REFRESH_MS = 60_000;

export function notifyAccountChange(event: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(event));
}

export function notifyFriendCount(count: number) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(FRIEND_COUNT_CHANGED, { detail: count }));
}

export function subscribeAccountRefresh(
  load: () => void | Promise<void>,
  { events = [], interval = 0, focus = true }: { events?: readonly string[]; interval?: number; focus?: boolean } = {},
) {
  let active = true;
  let running = false;
  let queued = false;
  let lastStarted = Date.now();
  const run = async (force = false, resumed = false) => {
    if (!active || document.visibilityState !== "visible") return;
    if (running) {
      if (force) queued = true;
      return;
    }
    if (!force && !resumed && Date.now() - lastStarted < 5_000) return;
    running = true;
    lastStarted = Date.now();
    try { await load(); } finally {
      running = false;
      if (queued) { queued = false; void run(true); }
    }
  };
  const onFocus = () => { void run(); };
  const onChange = () => { void run(true); };
  const onVisibility = () => { void run(false, true); };
  if (focus) {
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
  }
  for (const event of events) window.addEventListener(event, onChange);
  const timer = interval ? window.setInterval(onFocus, interval) : undefined;
  void run(true);
  return () => {
    active = false;
    if (timer !== undefined) window.clearInterval(timer);
    if (focus) {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    }
    for (const event of events) window.removeEventListener(event, onChange);
  };
}
