import Link from "next/link";
import { AudioLines, Quote } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex lg:flex-col">
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            background:
              "radial-gradient(1000px 500px at 10% 0%, oklch(0.45 0.18 285 / 0.55), transparent 60%), radial-gradient(700px 400px at 90% 100%, oklch(0.5 0.14 190 / 0.35), transparent 60%)",
          }}
        />
        <div className="relative flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600">
            <AudioLines className="size-4 text-white" strokeWidth={2.2} />
          </div>
          <div>
            <p className="text-[14px] leading-tight font-semibold text-white">Vaani</p>
            <p className="text-[10.5px] leading-tight text-sidebar-muted">Voice agent console</p>
          </div>
        </div>

        <div className="relative my-auto max-w-md">
          <h1 className="text-[28px] leading-[1.2] font-semibold tracking-[-0.02em] text-white">
            Telugu-first calling, run like a real operation.
          </h1>
          <p className="mt-3 text-[13.5px] leading-relaxed text-sidebar-muted">
            Campaigns, leads, live calls, transcripts with English translation, site visits and agent configuration —
            in one console your sales team actually enjoys using.
          </p>

          <div className="mt-8 rounded-xl border border-white/10 bg-white/[0.04] p-4">
            <Quote className="size-4 text-white/30" />
            <p lang="te" className="mt-2 font-telugu text-[14px] leading-[1.9] text-white/90">
              “నమస్కారం అండి! నేను ప్రియా. ఈ కాల్ ఆటోమేటెడ్ మరియు రికార్డ్ అవుతుంది. మీరు బెంజ్ సర్కిల్ దగ్గర 3BHK కోసం
              చూస్తున్నారని చూశాను.”
            </p>
            <p className="mt-2 text-[11px] text-white/45">
              Every call opens with an automated-assistant and recording disclosure.
            </p>
          </div>
        </div>

        <div className="relative flex items-center gap-4 text-[10.5px] text-sidebar-muted">
          <span>Supabase is the system of record</span>
          <span className="size-1 rounded-full bg-white/20" />
          <span>RLS on every table</span>
        </div>
      </div>

      {/* Form panel */}
      <div className="flex flex-col bg-background">
        <div className="flex items-center justify-between px-6 py-5 lg:justify-end">
          <Link href="/overview" className="flex items-center gap-2 lg:hidden">
            <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600">
              <AudioLines className="size-4 text-white" />
            </div>
            <span className="text-[13px] font-semibold">Vaani</span>
          </Link>
          <Link href="/overview" className="text-[11.5px] text-muted-foreground hover:text-foreground">
            Continue to demo →
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-12">
          <div className="w-full max-w-[380px]">{children}</div>
        </div>
      </div>
    </div>
  );
}
