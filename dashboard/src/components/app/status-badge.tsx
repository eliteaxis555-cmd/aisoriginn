import { Badge } from "@/components/ui/badge";
import type { StatusMeta, Tone } from "@/lib/constants";

export function StatusBadge({
  meta,
  showDot = true,
  size = "default",
  className,
}: {
  meta: StatusMeta | undefined;
  showDot?: boolean;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  if (!meta) return <span className="text-muted-foreground">—</span>;
  const dot: Record<Tone, string> = {
    neutral: "bg-muted-foreground/60",
    muted: "bg-muted-foreground/40",
    primary: "bg-primary",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
    info: "bg-info",
  };
  return (
    <Badge tone={meta.tone} size={size} className={className}>
      {showDot ? <span className={`size-1.5 rounded-full ${dot[meta.tone]}`} /> : null}
      {meta.label}
    </Badge>
  );
}

/** Live calls pulse a little. */
export function LiveDot({ label = "Live" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-success-soft px-2 py-0.5 text-2xs font-medium text-success-foreground">
      <span className="relative flex size-1.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-70" />
        <span className="relative inline-flex size-1.5 rounded-full bg-success" />
      </span>
      {label}
    </span>
  );
}
