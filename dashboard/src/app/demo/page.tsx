import type { Metadata } from "next";
import { CheckCircle2, Clock3, Globe2, Sparkles } from "lucide-react";

import { DemoCall } from "./demo-call";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Talk to Priya — live Telugu voice agent",
  description:
    "Try a real Telugu AI voice agent in your browser. No signup, no app — click once and speak.",
  robots: { index: true, follow: true },
};

function maxSeconds(): number {
  const value = Number(process.env.DEMO_MAX_CALL_SECONDS);
  return Number.isFinite(value) && value > 0 ? value : 240;
}

export default function DemoPage() {
  const limit = maxSeconds();

  return (
    <main className="relative min-h-dvh overflow-hidden bg-slate-950 text-white">
      {/* Ambient background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-32 top-[-10%] size-[38rem] rounded-full bg-emerald-500/20 blur-[120px]" />
        <div className="absolute -right-24 bottom-[-20%] size-[34rem] rounded-full bg-teal-400/15 blur-[120px]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(255,255,255,0.06),transparent_45%)]" />
      </div>

      <div className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-6 py-8 sm:px-10">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-emerald-400 text-emerald-950">
              <Sparkles className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">Vaani</span>
          </div>
          <span className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-white/60">
            Live AI demo
          </span>
        </header>

        <section className="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[1.1fr_0.9fr] lg:gap-8">
          <div className="max-w-xl">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-1 text-[11px] font-medium text-emerald-200">
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-300" />
              Priya is online
            </p>

            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">
              Talk to Priya.
              <span className="mt-3 block text-2xl font-normal text-white/60 sm:text-3xl">
                మీ ఇంటి అవసరం గురించి 2 నిమిషాలు మాట్లాడండి.
              </span>
            </h1>

            <p className="mt-5 max-w-md text-sm leading-relaxed text-white/60">
              This is a real Telugu voice agent — the same one that qualifies
              site-visit leads for a Hyderabad real-estate team. No signup, no
              app, no phone call. Click once and speak.
            </p>

            <ul className="mt-8 space-y-3 text-sm text-white/70">
              <li className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                Speaks natural Telugu, understands English and mixed speech
              </li>
              <li className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                Asks about location, budget and BHK — like a real sales call
              </li>
              <li className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-300" />
                Answers in under a second, and stops when you say stop
              </li>
            </ul>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-[11px] text-white/40">
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="size-3.5" /> {Math.round(limit / 60)}-minute demo
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Globe2 className="size-3.5" /> Works in Chrome, Edge, Safari
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5" /> No card, no signup
              </span>
            </div>
          </div>

          <div className="flex justify-center lg:justify-end">
            <DemoCall agentName="Priya" maxSeconds={limit} />
          </div>
        </section>

        <footer className="flex flex-col items-center justify-between gap-2 border-t border-white/10 pt-6 text-[11px] text-white/35 sm:flex-row">
          <span>© {new Date().getFullYear()} Vaani · Telugu voice agents for real estate</span>
          <span>Built on LiveKit, Groq, Cartesia and Soniox</span>
        </footer>
      </div>
    </main>
  );
}
