"use client";

import { subscribeAccountRefresh, notifyFriendCount, FRIENDS_CHANGED, SOCIAL_REFRESH_MS } from "@/lib/accountRefresh";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FriendServiceError, type FriendAccountSnapshot, type FriendSnapshot, type Student } from "../friendData";
import { createFriendService } from "../friendService";

const panel = "rounded-2xl border border-[#d4e2d7] bg-white p-5 shadow-sm sm:p-7";
const primary = "disabled:cursor-not-allowed disabled:opacity-50 inline-flex items-center justify-center rounded-xl bg-[#21833c] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#176c30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]";
const secondary = "disabled:cursor-not-allowed disabled:opacity-50 inline-flex items-center justify-center rounded-xl border border-[#b7cdbd] px-4 py-2.5 text-sm font-semibold text-[#215735] transition hover:bg-[#edf5ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]";

type Confirmation = {
  action: "decline" | "cancel";
  student: Student;
};

type RequestAction = "accept" | "decline" | "cancel";

function StudentIdentity({ student }: { student: Student }) {
  const initials = student.name.split(" ").map((part) => part[0]).slice(0, 2).join("");
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e4f3e6] text-sm font-extrabold text-[#215735]">{initials}</div>
      <div className="min-w-0">
        <p className="break-words font-bold text-[#17382e]">{student.name}</p>
        <p className="mt-0.5 break-words text-xs text-[#516f62]">{student.major}</p>
      </div>
    </div>
  );
}

function getAction(service: ReturnType<typeof createFriendService>, action: RequestAction, userId: string) {
  if (action === "accept") return service.acceptFriendRequest(userId);
  if (action === "decline") return service.declineFriendRequest(userId);
  return service.cancelFriendRequest(userId);
}

export default function FriendRequestsContent() {
  const [service] = useState(createFriendService);
  const [snapshot, setSnapshot] = useState<FriendAccountSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);
  const [pending, setPending] = useState<{ action: RequestAction; userId: string } | null>(null);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const operation = useRef(false);
  const mutationVersion = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    let loadingSnapshot = false;

    async function loadRequests() {
      if (operation.current || loadingSnapshot || dialog.current?.open) return;
      loadingSnapshot = true;
      const version = mutationVersion.current;
      try {
        const result = await service.getSnapshot();
        if (active && version === mutationVersion.current) { setSnapshot(result); notifyFriendCount(result.incoming.length); setLoadError(""); }
      } catch {
        if (active && version === mutationVersion.current) setLoadError("Could not load your friend requests. Please try again.");
      } finally {
        loadingSnapshot = false;
        if (active) setLoading(false);
      }
    }

    const unsubscribe = subscribeAccountRefresh(loadRequests, { events: [FRIENDS_CHANGED], interval: SOCIAL_REFRESH_MS });
    return () => { active = false; unsubscribe(); };
  }, [service, loadVersion]);

  const incoming = snapshot?.incoming ?? [];
  const outgoing = snapshot?.outgoing ?? [];

  async function act(student: Student, action: RequestAction, inDialog = false) {
    if (operation.current) return false;
    operation.current = true;
    mutationVersion.current += 1;
    setPending({ action, userId: student.id });
    setMessage("");
    setActionError("");
    setDialogError("");

    try {
      const updated: FriendSnapshot = await getAction(service, action, student.id);
      setSnapshot((current) => current ? { ...current, ...updated } : current);
      notifyFriendCount(updated.incoming.length);
      if (action === "accept") setMessage(`You and ${student.name} are now friends.`);
      else if (action === "decline") setMessage(`Friend request from ${student.name} declined.`);
      else setMessage(`Friend request to ${student.name} canceled.`);
      return true;
    } catch (error) {
      const text = error instanceof FriendServiceError
        ? error.message
        : "Could not complete this action. Please try again.";
      if (inDialog) setDialogError(text);
      else setActionError(text);
      return false;
    } finally {
      operation.current = false;
      setPending(null);
    }
  }

  function confirmRequestAction(student: Student, action: "decline" | "cancel") {
    if (operation.current) return;
    setDialogError("");
    setConfirmation({ student, action });
    dialog.current?.showModal();
  }

  async function confirmAction() {
    if (!confirmation || operation.current) return;
    if (await act(confirmation.student, confirmation.action, true)) {
      dialog.current?.close();
    }
  }

  function retryLoading() {
    setLoadError("");
    setActionError("");
    setMessage("");
    setLoading(true);
    setLoadVersion((version) => version + 1);
  }

  return (
    <main className="w-full flex-1 bg-[#f0f6f1] text-[#102e25]">
      <div className="mx-auto max-w-4xl px-5 py-9 sm:px-8 sm:py-12 lg:px-12">
        <Link href="/friends" className="inline-flex min-h-10 items-center text-sm font-semibold text-[#215735] underline decoration-[#9dbda4] underline-offset-4 hover:text-[#176c30]">Back to Friends</Link>
        <header className="mb-8 mt-6">
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-[#368454]">Social</p>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Friend Requests</h1>
          <div className="mt-3 h-1 w-16 rounded-full bg-[#64b66a]"/>
          <p className="mt-4 max-w-2xl leading-relaxed text-[#516f62]">Review incoming requests and manage the requests you&apos;ve sent.</p>
        </header>

        {loading ? (
          <div role="status" className={`${panel} flex items-center justify-center py-12 text-sm text-[#516f62]`}>Loading friend requests...</div>
        ) : loadError || !snapshot ? (
          <div className={`${panel} space-y-3`}>
            <p role="alert" className="text-sm text-[#991b1b]">{loadError || "Could not load your friend requests."}</p>
            <button type="button" onClick={retryLoading} className={secondary}>Try again</button>
          </div>
        ) : (
          <>
            {message && <p role="status" aria-live="polite" className="mb-4 rounded-xl border border-[#c6e2cc] bg-[#e4f3e6] px-4 py-3 text-sm text-[#215735]">{message}</p>}
            {actionError && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#fecaca] bg-[#fff0f0] px-4 py-3 text-sm text-[#991b1b]"><span>{actionError}</span><button type="button" disabled={pending !== null} onClick={retryLoading} className={secondary}>Refresh requests</button></div>}
            <section className={`${panel} mb-5`} aria-labelledby="incoming-heading">
              <div className="flex items-center justify-between gap-3">
                <h2 id="incoming-heading" className="text-xl font-bold">Incoming requests</h2>
                <span className="rounded-full bg-[#e4f3e6] px-2.5 py-1 text-xs font-bold tabular-nums text-[#215735]">{incoming.length}</span>
              </div>
              {incoming.length === 0 ? (
                <p className="mt-4 rounded-lg bg-[#f5f9f5] p-4 text-sm text-[#516f62]">No incoming requests right now.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[#e0e9e2]">
                  {incoming.map((student) => (
                    <li key={student.id} className="flex flex-wrap items-center gap-3 py-4">
                      <StudentIdentity student={student}/>
                      <div className="flex w-full gap-2 sm:w-auto">
                        <button type="button" disabled={pending !== null} onClick={() => void act(student, "accept")} className={primary}>{pending?.userId === student.id && pending.action === "accept" ? "Accepting..." : "Accept"}</button>
                        <button type="button" disabled={pending !== null} onClick={() => confirmRequestAction(student, "decline")} className={secondary}>Decline</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={panel} aria-labelledby="outgoing-heading">
              <div className="flex items-center justify-between gap-3">
                <h2 id="outgoing-heading" className="text-xl font-bold">Sent requests</h2>
                <span className="rounded-full bg-[#edf5ee] px-2.5 py-1 text-xs font-bold tabular-nums text-[#516f62]">{outgoing.length}</span>
              </div>
              {outgoing.length === 0 ? (
                <p className="mt-4 rounded-lg bg-[#f5f9f5] p-4 text-sm text-[#516f62]">No outgoing requests.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[#e0e9e2]">
                  {outgoing.map((student) => (
                    <li key={student.id} className="flex flex-wrap items-center gap-3 py-4">
                      <StudentIdentity student={student}/>
                      <div className="flex w-full items-center justify-between gap-3 sm:w-auto">
                        <span className="text-xs font-medium text-[#516f62]">Pending</span>
                        <button type="button" disabled={pending !== null} onClick={() => confirmRequestAction(student, "cancel")} className={secondary}>Cancel request</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      <dialog
        ref={dialog}
        aria-labelledby="request-confirm-title"
        aria-describedby="request-confirm-description"
        onClose={() => { setConfirmation(null); setDialogError(""); }}
        onCancel={(event) => { if (operation.current) event.preventDefault(); }}
        onClick={(event) => { if (event.target === event.currentTarget && !operation.current) dialog.current?.close(); }}
        className="fixed inset-0 m-auto max-h-[calc(100%_-_2rem)] w-[calc(100%_-_2rem)] max-w-[420px] overflow-y-auto rounded-[22px] border border-[#dce9df] bg-white p-0 text-[#102e25] shadow-[0_24px_80px_rgba(10,45,38,0.24)] backdrop:bg-[#0a2d26]/55"
      >
        <div className="h-2 bg-[#0a2d26]"/>
        <div className="p-6 sm:p-7">
          <h2 id="request-confirm-title" className="text-xl font-extrabold tracking-tight">
            {confirmation?.action === "decline" ? "Decline friend request?" : "Cancel friend request?"}
          </h2>
          <p id="request-confirm-description" className="mt-3 text-sm leading-relaxed text-[#516f62]">
            {confirmation?.action === "decline"
              ? `Decline the friend request from ${confirmation.student.name}?`
              : confirmation
                ? `Cancel your outgoing friend request to ${confirmation.student.name}?`
                : ""}
          </p>
          {dialogError && <div className="mt-4 space-y-2 rounded-lg border border-[#fecaca] bg-[#fff0f0] p-3 text-sm text-[#991b1b]"><p role="alert">{dialogError}</p><button type="button" disabled={pending !== null} onClick={() => { dialog.current?.close(); retryLoading(); }} className={secondary}>Refresh requests</button></div>}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" disabled={pending !== null} onClick={() => dialog.current?.close()} className={secondary}>Keep request</button>
            <button type="button" disabled={pending !== null || !confirmation} onClick={() => void confirmAction()} className={primary}>{pending ? "Please wait..." : confirmation?.action === "decline" ? "Decline request" : "Cancel request"}</button>
          </div>
        </div>
      </dialog>
    </main>
  );
}
