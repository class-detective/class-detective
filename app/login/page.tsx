"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { notifyAuthSessionChanged } from "@/lib/authSessionEvents";
import { useState, useSyncExternalStore, type FormEvent } from "react";

const subscribeToHydration = () => () => {};
const getHydratedSnapshot = () => true;
const getServerHydratedSnapshot = () => false;

export default function LoginPage() {
  const router = useRouter();
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    getHydratedSnapshot,
    getServerHydratedSnapshot,
  );
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = event.currentTarget;
    const formData = new FormData(form);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    setFormError("");
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const result: { error?: string } = await response.json();

      if (!response.ok) {
        setFormError(result.error || "Unable to log in. Please try again.");
        return;
      }

      form.reset();
      setShowPassword(false);
      notifyAuthSessionChanged();
      router.replace("/");
    } catch {
      setFormError("Unable to log in right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex w-full flex-1 items-center justify-center overflow-hidden bg-[#f0f6f1] px-5 py-12 text-[#16362e] sm:px-8 lg:py-16">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute left-1/2 top-1/2 h-[620px] w-[1200px] max-w-none -translate-x-1/2 -translate-y-1/2"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(159,198,171,0.10), transparent 63%)",
          }}
        />

        <div className="absolute left-1/2 top-1/2 hidden h-[570px] w-[1180px] max-w-none -translate-x-1/2 -translate-y-1/2 xl:block">
          <Image
            src="/images/grad-cap.png"
            alt=""
            width={270}
            height={270}
            className="absolute left-[30px] top-[116px] h-[270px] w-[270px] -rotate-[8deg] object-contain opacity-[0.40]"
          />
          <Image
            src="/images/mag-glass.png"
            alt=""
            width={270}
            height={270}
            className="absolute right-0 top-[86px] h-[270px] w-[270px] rotate-[8deg] object-contain opacity-[0.40]"
          />
        </div>
      </div>

      <section aria-labelledby="login-title" className="relative z-10 w-full max-w-[535px]">
        <div className="mb-8 text-center">
          <h1
            id="login-title"
            className="text-3xl font-extrabold leading-tight tracking-tight text-[#102e25] sm:text-4xl"
          >
            Log in to Class Detective
          </h1>
          <p className="mx-auto mt-3 max-w-[450px] text-base leading-relaxed text-[#557166] sm:text-lg">
            Access your courses, transcripts, and saved plans.
          </p>
        </div>

        <div className="rounded-[22px] border border-[#dbe6df] bg-white px-6 py-8 shadow-[0_18px_55px_rgba(24,63,46,0.10)] sm:px-10 sm:py-10">
          <form method="post" onSubmit={handleSubmit} data-hydrated={hydrated} className="space-y-6">
            <div>
              <label htmlFor="login-email" className="mb-2 block text-sm font-bold text-[#17382e]">
                Email
              </label>
              <div className="relative">
                <Image
                  src="/images/features/mail.png"
                  alt=""
                  width={22}
                  height={22}
                  className="pointer-events-none absolute left-4 top-1/2 h-[22px] w-[22px] -translate-y-1/2 opacity-55"
                />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  placeholder="email@example.com"
                  onChange={() => setFormError("")}
                  className="block h-14 w-full rounded-xl border border-[#bfcec5] bg-[#fbfdfb] py-3 pl-12 pr-4 text-base text-[#17382e] outline-none transition-colors placeholder:text-[#82968c] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="mb-2 block text-sm font-bold text-[#17382e]">
                Password
              </label>
              <div className="relative">
                <Image
                  src="/images/features/lock.png"
                  alt=""
                  width={22}
                  height={22}
                  className="pointer-events-none absolute left-4 top-1/2 h-[22px] w-[22px] -translate-y-1/2 opacity-55"
                />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  maxLength={128}
                  placeholder="Enter your password"
                  onChange={() => setFormError("")}
                  className="block h-14 w-full rounded-xl border border-[#bfcec5] bg-[#fbfdfb] py-3 pl-12 pr-20 text-base text-[#17382e] outline-none transition-colors placeholder:text-[#82968c] focus:border-[#278447] focus:ring-2 focus:ring-[#278447]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-4 top-1/2 -translate-y-1/2 rounded px-1 py-2 text-sm font-semibold text-[#287344] transition-colors hover:text-[#15522c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#278447]"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={!hydrated || isSubmitting}
              className="flex h-14 w-full items-center justify-center rounded-xl bg-[#21833c] px-5 text-base font-bold text-white shadow-sm transition-colors hover:bg-[#176c30] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#21833c] disabled:cursor-wait disabled:opacity-70"
            >
              {isSubmitting ? "Logging in..." : "Log in"}
            </button>

            {formError && (
              <p role="alert" className="rounded-lg bg-[#fff2f1] px-4 py-3 text-center text-sm leading-relaxed text-[#9b2828]">
                {formError}
              </p>
            )}
          </form>

          <p className="mt-7 text-center text-sm text-[#526d61] sm:text-base">
            Don&apos;t have an account?{" "}
            <Link
              href="/signup"
              className="font-bold text-[#1b7b3b] underline decoration-[#1b7b3b]/30 underline-offset-4 hover:text-[#12552b] hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21833c]"
            >
              Sign up
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
