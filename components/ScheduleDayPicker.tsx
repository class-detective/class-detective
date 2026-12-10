"use client";

import { useState } from "react";

export type ScheduleDay = { key: string; label: string; name: string };

/**
 * On phones a five-day schedule grid is too narrow to read, so the grid shows
 * one day at a time and these buttons switch days. From the `sm` breakpoint up
 * the buttons are hidden and every day is shown, as before.
 */
export function useScheduleDay(days: ScheduleDay[], busyDays: string[]) {
  const [chosen, setChosen] = useState<string | null>(null);
  const keys = days.map((day) => day.key);
  const active = chosen && keys.includes(chosen)
    ? chosen
    : keys.find((key) => busyDays.includes(key)) ?? keys[0] ?? "";
  return { active, setActive: setChosen };
}

/** Classes for a day column: hidden on phones unless it is the chosen day. */
export function scheduleDayClass(day: string, active: string) {
  return day === active ? "" : "hidden sm:block";
}

export default function ScheduleDayPicker({ days, active, busyDays, onChange }: { days: ScheduleDay[]; active: string; busyDays: string[]; onChange: (key: string) => void }) {
  if (days.length < 2) return null;
  return (
    <div role="group" aria-label="Day to show" className="mt-4 flex gap-1 sm:hidden">
      {days.map((day) => {
        const selected = day.key === active;
        const busy = busyDays.includes(day.key);
        return (
          <button
            key={day.key}
            type="button"
            aria-pressed={selected}
            aria-label={`${day.name}${busy ? "" : ", no classes"}`}
            onClick={() => onChange(day.key)}
            className={`min-h-11 flex-1 rounded-lg border px-1 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236a3c] ${
              selected
                ? "border-[#236a3c] bg-[#e3f6df] text-[#1f6b37]"
                : busy
                  ? "border-[#dce9df] bg-white text-[#2c5246]"
                  : "border-[#e5eee7] bg-white text-[#8aa096]"
            }`}
          >
            {day.label}
          </button>
        );
      })}
    </div>
  );
}
