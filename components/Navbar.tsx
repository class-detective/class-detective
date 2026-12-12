"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { FRIEND_COUNT_CHANGED, FRIENDS_CHANGED } from "@/lib/accountRefresh";
import { AUTH_SESSION_CHANGED } from "@/lib/authSessionEvents";
import { useNavigationGuard } from "@/components/NavigationGuard";

export type AuthState =
  | { status: "loading" | "signedOut" | "error" }
  | { status: "signedIn" };

function getSessionEmail(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const user = (value as Record<string, unknown>).user;

  if (typeof user !== "object" || user === null || Array.isArray(user)) {
    return null;
  }

  const email = (user as Record<string, unknown>).email;
  return typeof email === "string" ? email : null;
}

function NavbarRouteObserver({ onPathChange }: { onPathChange: (pathname: string) => void }) {
  const pathname = usePathname();

  useEffect(() => {
    onPathChange(pathname);
  }, [pathname, onPathChange]);

  return null;
}

export default function Navbar({
  initialAuthState = { status: "loading" },
  awaitingServer = false,
}: {
  initialAuthState?: AuthState;
  awaitingServer?: boolean;
} = {}) {
  const [pathname, setPathname] = useState<string | null>(null);
  const router = useRouter();
  const { confirmNavigation } = useNavigationGuard();
  const [authState, setAuthState] = useState<AuthState>(initialAuthState);
  const [incomingCount, setIncomingCount] = useState<number | null>(null);
  useEffect(() => {
    if (authState.status !== "signedIn") return;
    let controller: AbortController | null = null;
    let active = true;
    function refreshCount() {
      if (!active || document.visibilityState !== "visible") return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      void fetch("/api/friends/incoming-count", { cache: "no-store", signal: request.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("Request count unavailable");
          const data = await response.json();
          if (active && !request.signal.aborted) setIncomingCount(Number.isSafeInteger(data.count) && data.count >= 0 ? data.count : null);
        }).catch(() => { if (active && !request.signal.aborted) setIncomingCount(null); });
    }
    function receiveCount(event: Event) {
      const count = (event as CustomEvent<number>).detail;
      if (!Number.isSafeInteger(count) || count < 0) return;
      controller?.abort();
      setIncomingCount(count);
    }
    function authChanged() {
      setIncomingCount(null);
      refreshCount();
    }
    refreshCount();
    const interval = window.setInterval(refreshCount, 60_000);
    window.addEventListener("focus", refreshCount);
    document.addEventListener("visibilitychange", refreshCount);
    window.addEventListener(FRIENDS_CHANGED, refreshCount);
    window.addEventListener(FRIEND_COUNT_CHANGED, receiveCount);
    window.addEventListener(AUTH_SESSION_CHANGED, authChanged);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshCount);
      document.removeEventListener("visibilitychange", refreshCount);
      window.removeEventListener(FRIENDS_CHANGED, refreshCount);
      window.removeEventListener(FRIEND_COUNT_CHANGED, receiveCount);
      window.removeEventListener(AUTH_SESSION_CHANGED, authChanged);
    };
  }, [authState.status, pathname]);

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutNotice, setLogoutNotice] = useState<"success" | "error" | null>(null);
  const logoutDialog = useRef<HTMLDialogElement>(null);
  const logoutPending = useRef(false);
  const sessionGeneration = useRef(0);

  useEffect(() => {
    if (logoutNotice !== "success") return;
    const timer = window.setTimeout(() => setLogoutNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [logoutNotice]);

  useEffect(() => {
    if (awaitingServer) return;

    let controller: AbortController | undefined;
    let retryTimer: number | undefined;

    function cancelSessionCheck() {
      controller?.abort();
      controller = undefined;
      window.clearTimeout(retryTimer);
    }

    function refreshSession(force = false) {
      if (logoutPending.current || (controller && !force)) return;
      cancelSessionCheck();
      const requestController = new AbortController();
      controller = requestController;
      const generation = sessionGeneration.current;
      const isCurrent = () => !requestController.signal.aborted && generation === sessionGeneration.current;

      function finish() {
        if (controller === requestController) controller = undefined;
      }

      function retry(attempt: number, unauthorized: number) {
        retryTimer = window.setTimeout(() => void loadSession(attempt + 1, unauthorized), 250 * (attempt + 1));
      }

      async function loadSession(attempt = 0, unauthorized = 0) {
        if (!isCurrent()) {
          finish();
          return;
        }

        try {
          const response = await fetch("/api/auth/session", {
            cache: "no-store",
            credentials: "same-origin",
            signal: requestController.signal,
          });

          if (!isCurrent()) {
            finish();
            return;
          }

          if (response.status === 401) {
            if (unauthorized > 0) {
              setIncomingCount(null);
              setAuthState({ status: "signedOut" });
              finish();
            } else if (attempt < 2) {
              retry(attempt, 1);
            } else {
              setIncomingCount(null);
              setAuthState({ status: "error" });
              finish();
            }
            return;
          }

          if (!response.ok) {
            throw new Error(`Session lookup failed with status ${response.status}`);
          }

          const email = getSessionEmail(await response.json());
          if (!email) throw new Error("Session response did not contain a user email.");
          if (isCurrent()) setAuthState({ status: "signedIn" });
          finish();
        } catch (error) {
          if (!isCurrent()) {
            finish();
            return;
          }
          if (attempt < 2) {
            retry(attempt, 0);
            return;
          }
          console.error("Unable to verify student account session:", error);
          setIncomingCount(null);
          setAuthState({ status: "error" });
          finish();
        }
      }

      void loadSession();
    }

    const handleAuthChange = () => refreshSession(true);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") refreshSession();
    };

    if (initialAuthState.status === "loading" || initialAuthState.status === "error") refreshSession();
    window.addEventListener(AUTH_SESSION_CHANGED, handleAuthChange);
    window.addEventListener("focus", handleVisibility);
    document.addEventListener("visibilitychange", handleVisibility);
    const interval = window.setInterval(handleVisibility, 60_000);

    return () => {
      cancelSessionCheck();
      window.removeEventListener(AUTH_SESSION_CHANGED, handleAuthChange);
      window.removeEventListener("focus", handleVisibility);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
    };
  }, [awaitingServer, initialAuthState.status]);

  function guardNavigation(event: { preventDefault: () => void }) {
    if (!confirmNavigation()) event.preventDefault();
  }

  async function handleLogout() {
    if (logoutPending.current || authState.status !== "signedIn") return;
    logoutDialog.current?.close();
    if (!confirmNavigation()) return;
    logoutPending.current = true;
    sessionGeneration.current += 1;
    setIsLoggingOut(true);
    setLogoutNotice(null);

    try {
      const response = await fetch("/api/auth/session", { method: "DELETE" });

      if (!response.ok) {
        throw new Error(`Logout failed with status ${response.status}`);
      }

      setAuthState({ status: "signedOut" });
      setIncomingCount(null);
      setLogoutNotice("success");
      router.replace("/");
    } catch (error) {
      console.error("Unable to log out student account:", error);
      setLogoutNotice("error");
    } finally {
      logoutPending.current = false;
      setIsLoggingOut(false);
    }
  }

  const isActive = (href: string) =>
    pathname !== null && (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

  const navLinkClass = (href: string) =>
    `py-2 transition-colors hover:text-white lg:py-0 lg:pb-1 ${
      isActive(href)
        ? "border-b-2 border-[#92e588] text-white"
        : "text-white/85"
    }`;

  return (
    <>
      <Suspense fallback={null}>
        <NavbarRouteObserver onPathChange={setPathname} />
      </Suspense>
      <header className="relative z-10 border-b border-white/10 bg-[#0a2d26] text-white">
        <nav
          aria-label="Main navigation"
          className="flex w-full flex-wrap items-center justify-between gap-x-7 gap-y-4 px-6 py-4 sm:px-8 lg:px-12"
        >
          <Link href="/" onNavigate={guardNavigation} className="flex shrink-0 items-center gap-3" aria-label="Class Detective home">
            <Image
              src="/images/logo-white.png"
              alt=""
              width={48}
              height={48}
              className="h-11 w-11 object-contain sm:h-12 sm:w-12"
            />
            <span className="text-xl font-extrabold tracking-tight sm:text-2xl">
              Class Detective
            </span>
          </Link>

          <div className="order-3 flex w-full flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm font-semibold sm:gap-x-9 sm:text-base lg:order-2 lg:w-auto">
            <Link href="/courses" onNavigate={guardNavigation} aria-current={isActive("/courses") ? "page" : undefined} className={navLinkClass("/courses")}>
              Courses
            </Link>
            {authState.status === "loading" && (
              <>
                <span aria-hidden="true" className="invisible py-2 lg:py-0 lg:pb-1">Planner</span>
                <span aria-hidden="true" className="invisible py-2 lg:py-0 lg:pb-1">Academic History</span>
                <span aria-hidden="true" className="invisible py-2 lg:py-0 lg:pb-1">Friends</span>
              </>
            )}
            {authState.status === "signedIn" && (
              <>
                <Link href="/planner" aria-current={isActive("/planner") ? "page" : undefined} className={navLinkClass("/planner")}>
                  Planner
                </Link>
                <Link href="/academic-history" onNavigate={guardNavigation} aria-current={isActive("/academic-history") ? "page" : undefined} className={navLinkClass("/academic-history")}>
                  Academic History
                </Link>
                <Link href="/friends" onNavigate={guardNavigation} aria-current={isActive("/friends") ? "page" : undefined} className={`${navLinkClass("/friends")} inline-flex items-center gap-1.5`}>
                  Friends{incomingCount !== null && incomingCount > 0 && <span data-testid="navbar-friend-requests" aria-label={`${incomingCount} incoming friend requests`} className="rounded-full bg-[#a3ee95] px-1.5 py-0.5 text-xs font-bold leading-none text-[#0a2d26] tabular-nums">{incomingCount > 99 ? "99+" : incomingCount}</span>}
                </Link>
              </>
            )}
            {authState.status === "signedOut" && (
              <Link href="/about" onNavigate={guardNavigation} aria-current={isActive("/about") ? "page" : undefined} className={navLinkClass("/about")}>
                About
              </Link>
            )}
          </div>

          <div className="order-2 ml-auto flex items-center gap-2 text-sm font-semibold sm:gap-3 lg:order-3">
            {authState.status === "signedIn" ? (
              <>
                <Link
                  href="/dashboard"
                  onNavigate={guardNavigation}
                  aria-current={isActive("/dashboard") ? "page" : undefined}
                  className="rounded-lg bg-[#a3ee95] px-4 py-2.5 text-[#082b23] transition-colors hover:bg-[#bef9b2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Dashboard
                </Link>
                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={() => logoutDialog.current?.showModal()}
                  className="rounded-lg border border-white/65 px-4 py-2.5 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-wait disabled:opacity-60"
                >
                  {isLoggingOut ? "Logging out..." : "Log out"}
                </button>
              </>
            ) : authState.status === "signedOut" ? (
              <>
                <Link
                  href="/login"
                  onNavigate={guardNavigation}
                  className="rounded-lg border border-white/65 px-4 py-2.5 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Login
                </Link>
                <Link
                  href="/signup"
                  onNavigate={guardNavigation}
                  className="rounded-lg bg-[#a3ee95] px-4 py-2.5 text-[#082b23] transition-colors hover:bg-[#bef9b2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Sign Up
                </Link>
              </>
            ) : authState.status === "error" ? (
              <span role="alert" className="rounded px-2 py-1 text-xs text-[#ffd6d6]">
                Session status unavailable
              </span>
            ) : (
              <div role="status" className="flex h-10 w-[190px] items-center justify-end">
                <span className="sr-only">Checking session...</span>
              </div>
            )}
          </div>
        </nav>
      </header>
      <dialog
        ref={logoutDialog}
        aria-labelledby="logout-dialog-title"
        aria-describedby="logout-dialog-description"
        className="fixed inset-0 m-auto max-h-[calc(100%_-_2rem)] w-[calc(100%_-_2rem)] max-w-[420px] overflow-auto rounded-[22px] border border-[#dbe6df] bg-white p-0 text-[#102e25] shadow-[0_18px_55px_rgba(24,63,46,0.25)] backdrop:bg-[#082b23]/45"
        onClick={(event) => {
          if (event.target === event.currentTarget) logoutDialog.current?.close();
        }}
      >
        <div className="h-2 bg-[#0a2d26]" />
        <div className="p-6 sm:p-7">
          <h2 id="logout-dialog-title" className="text-xl font-extrabold tracking-tight">Log out?</h2>
          <div className="mt-3 h-1 w-12 rounded-full bg-[#64b66a]" />
          <p id="logout-dialog-description" className="mt-4 text-sm leading-relaxed text-[#516f62]">
            Are you sure you want to log out of Class Detective?
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => logoutDialog.current?.close()}
              className="rounded-lg border border-[#b7cdbd] px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-[#edf4ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#368454]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="rounded-lg bg-[#0a2d26] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#17483a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#368454] disabled:cursor-wait disabled:opacity-60"
            >
              Log out
            </button>
          </div>
        </div>
      </dialog>
      <div className="pointer-events-none fixed right-4 top-24 z-50 w-[calc(100%_-_2rem)] max-w-[320px] sm:right-6" aria-live="polite" aria-atomic="true">
        {logoutNotice && (
          <div className={`pointer-events-auto overflow-hidden rounded-xl border bg-white text-[#102e25] shadow-[0_12px_35px_rgba(24,63,46,0.18)] ${logoutNotice === "success" ? "border-[#b7d4bf]" : "border-[#e7c2c2]"}`}>
            <div className="flex items-start gap-3 p-4">
              <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${logoutNotice === "success" ? "bg-[#e4f3e6] text-[#368454]" : "bg-[#fceaea] text-[#a33d3d]"}`}>
                {logoutNotice === "success" ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                    <path d="m5 12 4 4L19 6" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="h-5 w-5">
                    <path d="M12 7v6m0 4h.01" />
                  </svg>
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{logoutNotice === "success" ? "Successfully logged out" : "Unable to log out"}</p>
                <p className="mt-1 text-xs text-[#516f62]">{logoutNotice === "success" ? "See you next time!" : "Please try again."}</p>
              </div>
              <button type="button" aria-label="Dismiss notification" onClick={() => setLogoutNotice(null)} className="rounded-md p-1 text-[#516f62] transition-colors hover:bg-[#edf4ee] focus-visible:outline-2 focus-visible:outline-[#368454]">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <div className={`h-1 ${logoutNotice === "success" ? "bg-[#64b66a]" : "bg-[#c98282]"}`} />
          </div>
        )}
      </div>
    </>
  );
}
