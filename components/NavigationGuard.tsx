"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";

const warning = "Your course plan has unsaved changes. Leaving this page may result in those changes being lost. Leave anyway?";

type NavigationGuard = {
  setBlocked: (blocked: boolean) => void;
  confirmNavigation: () => boolean;
};

const NavigationGuardContext = createContext<NavigationGuard | null>(null);

export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const blocked = useRef(false);
  const setBlocked = useCallback((value: boolean) => { blocked.current = value; }, []);
  const confirmNavigation = useCallback(() => !blocked.current || window.confirm(warning), []);
  const value = useMemo(() => ({ setBlocked, confirmNavigation }), [setBlocked, confirmNavigation]);

  return <NavigationGuardContext.Provider value={value}>{children}</NavigationGuardContext.Provider>;
}

export function useNavigationGuard() {
  const guard = useContext(NavigationGuardContext);
  if (!guard) throw new Error("NavigationGuardProvider is required.");
  return guard;
}

export function useUnsavedChangesWarning(blocked: boolean) {
  const { setBlocked } = useNavigationGuard();

  useLayoutEffect(() => {
    setBlocked(blocked);
    if (!blocked) return;

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      setBlocked(false);
    };
  }, [blocked, setBlocked]);
}
