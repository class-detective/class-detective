"use client";

import { useEffect, useId, useRef, useState } from "react";

export default function DepartmentPicker({ value, options, disabled, onChange, fieldClass }: {
  value: string;
  options: string[];
  disabled: boolean;
  onChange: (value: string) => void;
  fieldClass: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const visible = open && !disabled;
  const normalized = query.trim().toUpperCase();
  const filtered = options.filter((code) => code.toUpperCase().includes(normalized));
  const canSearchCode = /^[A-Z]{2,5}$/.test(normalized) && !options.includes(normalized) && filtered.length === 0;

  useEffect(() => {
    if (!visible) return;
    search.current?.focus();
    function closeOutside(event: MouseEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("click", closeOutside);
    return () => document.removeEventListener("click", closeOutside);
  }, [visible]);

  function closeAndFocus() {
    setOpen(false);
    trigger.current?.focus();
  }

  function select(code: string) {
    if (code !== value) onChange(code);
    closeAndFocus();
  }

  function firstOption() {
    root.current?.querySelector<HTMLButtonElement>("[data-department-option]")?.focus();
  }

  return (
    <div ref={root} className="min-w-0" role="group" aria-labelledby={`${id}-label`}
      onKeyDown={(event) => {
        if (visible && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeAndFocus();
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
      <span id={`${id}-label`} className="block text-sm font-semibold text-[#516f62]">Department</span>
      <button ref={trigger} type="button" disabled={disabled} aria-label="Department" aria-describedby={`${id}-value`} aria-expanded={visible} aria-controls={visible ? `${id}-picker` : undefined}
        className={`${fieldClass} mt-1 flex items-center justify-between gap-2 text-left font-semibold disabled:cursor-not-allowed disabled:opacity-60`}
        onClick={() => { setQuery(""); setOpen(!visible); }}>
        <span id={`${id}-value`} className="min-w-0 break-words">{disabled ? "Loading departments…" : value || "Select a department"}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-4 w-4 shrink-0 fill-current transition-transform ${visible ? "rotate-180" : ""}`}>
          <path d="M5.3 7.3a1 1 0 0 1 1.4 0L10 10.6l3.3-3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4Z" />
        </svg>
      </button>
      {visible && (
        <div id={`${id}-picker`} className="mt-2 overflow-hidden rounded-xl border border-[#cfddd4] bg-white shadow-lg">
          <div className="border-b border-[#e4ece7] p-2">
            <label htmlFor={`${id}-search`} className="sr-only">Search departments</label>
            <input ref={search} id={`${id}-search`} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search departments..." autoComplete="off"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (normalized && filtered.length === 1) select(filtered[0]);
                  else if (canSearchCode) select(normalized);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  firstOption();
                }
              }}
              className="w-full rounded-lg border border-[#dbe6df] px-3 py-2.5 text-sm text-[#17382e] outline-none placeholder:text-[#82968c] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20" />
          </div>
          <div role="group" aria-label="Available departments" className="max-h-60 overflow-y-auto p-1">
            {!normalized && <button type="button" data-department-option onClick={() => select("")} aria-pressed={!value}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  if (event.key === "ArrowDown") (event.currentTarget.nextElementSibling as HTMLButtonElement | null)?.focus();
                  else search.current?.focus();
                }
              }} className="w-full rounded-lg px-3 py-2.5 text-left text-sm text-[#516f62] hover:bg-[#f0f6f1] focus-visible:outline-2 focus-visible:outline-[#278447]">Select a department</button>}
            {canSearchCode ? <button type="button" data-department-option onClick={() => select(normalized)} className="w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#236a3c] hover:bg-[#f0f6f1] focus-visible:outline-2 focus-visible:outline-[#278447]">Search for {normalized}</button> : filtered.length === 0 ? <p role="status" className="px-3 py-4 text-center text-sm text-[#516f62]">No departments found.</p> : filtered.map((code) => (
              <button key={code} type="button" data-department-option aria-pressed={value === code} onClick={() => select(code)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                  event.preventDefault();
                  const next = event.key === "ArrowDown" ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling;
                  if (next instanceof HTMLButtonElement) next.focus();
                  else if (event.key === "ArrowUp") search.current?.focus();
                }} className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[#f0f6f1] focus-visible:outline-2 focus-visible:outline-[#278447] ${value === code ? "bg-[#e3f6df] font-bold text-[#1f6b37]" : "text-[#2c5246]"}`}>
                {code}{value === code && <span aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
