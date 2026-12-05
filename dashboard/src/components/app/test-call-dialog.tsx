"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AudioLines,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { Room, RoomEvent, Track, type RoomOptions } from "livekit-client";

import { cn } from "@/lib/utils";
import { formatClock } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Status = "idle" | "connecting" | "waiting" | "live" | "ended" | "error";

export function TestCallDialog({
  open,
  onOpenChange,
  agentId,
  agentName,
  leadId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentId: string;
  agentName: string;
  leadId?: string;
}) {
  const router = useRouter();
  const [status, setStatus] = React.useState<Status>("idle");
  const [error, setError] = React.useState("");
  const [seconds, setSeconds] = React.useState(0);
  const [muted, setMuted] = React.useState(false);
  const [agentPresent, setAgentPresent] = React.useState(false);
  const [roomName, setRoomName] = React.useState("");
  const [meetUrl, setMeetUrl] = React.useState("");
  const [audioBlocked, setAudioBlocked] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [forceRelay, setForceRelay] = React.useState(false);

  const roomRef = React.useRef<Room | null>(null);
  const audioRef = React.useRef<HTMLDivElement | null>(null);
  const audioReadyRef = React.useRef(false);

  const cleanup = React.useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      try {
        await room.disconnect();
      } catch {
        // already disconnected
      }
    }
    audioRef.current?.replaceChildren();
  }, []);

  React.useEffect(() => {
    if (!open) {
      void cleanup();
      setStatus("idle");
      setSeconds(0);
      setError("");
      setAgentPresent(false);
      setMuted(false);
      setAudioBlocked(false);
      audioReadyRef.current = false;
      setForceRelay(false);
      return;
    }

    let cancelled = false;

    const makeRoom = (options?: RoomOptions) => {
      const room = new Room({ adaptiveStream: true, dynacast: true, autoSubscribe: true, ...options });
      room.on(RoomEvent.TrackPublished, (publication, participant) => {
        console.log("[test-call] track published", publication.kind, participant.identity);
      });
      room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
        console.log("[test-call] track subscribed", track.kind, participant.identity);
        if (track.kind === Track.Kind.Audio) {
          audioReadyRef.current = true;
        }
        if (track.kind === Track.Kind.Audio && audioRef.current) {
          const element = track.attach();
          element.autoplay = true;
          audioRef.current.appendChild(element);
          void element.play().catch(() => setAudioBlocked(true));
        }
      });
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((element) => element.remove());
      });
      room.on(RoomEvent.ParticipantConnected, () => {
        if (roomRef.current === room) setAgentPresent(true);
      });
      room.on(RoomEvent.ParticipantDisconnected, () => {
        if (roomRef.current === room) setAgentPresent(false);
      });
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current === room) {
          setStatus((value) => (value === "ended" ? value : "ended"));
        }
      });
      return room;
    };

    const connectWithTimeout = async (
      room: Room,
      url: string,
      token: string,
      options?: { rtcConfig?: RTCConfiguration },
      timeoutMs = 30000,
    ) => {
      await Promise.race([
        room.connect(url, token, options),
        new Promise((_, reject) =>
          window.setTimeout(
            () =>
              reject(
                new Error(
                  `Timed out connecting to LiveKit after ${Math.round(timeoutMs / 1000)}s. Check your network and try again.`,
                ),
              ),
            timeoutMs,
          ),
        ),
      ]);
    };

    const start = async () => {
      setStatus("connecting");
      setError("");
      try {
        const response = await fetch("/api/livekit/test-call", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ agentId, leadId }),
        });
        const payload = (await response.json()) as {
          url?: string;
          token?: string;
          room?: string;
          meetUrl?: string;
          error?: string;
        };
        if (!response.ok || !payload.url || !payload.token) {
          throw new Error(payload.error ?? "Could not create the test room.");
        }
        if (cancelled) return;

        setRoomName(payload.room ?? "");
        setMeetUrl(payload.meetUrl ?? "");
        console.log("[test-call] room created", payload.room);

        let room = makeRoom();
        roomRef.current = room;
        console.log("[test-call] connecting", payload.url);

        const firstOptions: { rtcConfig?: RTCConfiguration } | undefined = forceRelay
          ? { rtcConfig: { iceTransportPolicy: "relay" } }
          : undefined;

        try {
          await connectWithTimeout(room, payload.url, payload.token, firstOptions, 8000);
        } catch (firstError) {
          if (cancelled) return;
          if (forceRelay) throw firstError;
          // Some networks block direct UDP/ICE. LiveKit Cloud also exposes
          // TURN; forcing relay is slower but usually connects. 8s is enough
          // for a direct ICE attempt; waiting 30s made the agent publish its
          // audio before the browser subscribed, so callers heard nothing.
          console.warn("[test-call] direct connection failed, retrying via TURN relay", firstError);
          roomRef.current = null;
          await room.disconnect().catch(() => undefined);
          room = makeRoom();
          roomRef.current = room;
          await connectWithTimeout(
            room,
            payload.url,
            payload.token,
            {
              rtcConfig: { iceTransportPolicy: "relay" },
            },
            20000,
          );
        }

        if (cancelled) {
          await room.disconnect();
          return;
        }

        // Advance the UI immediately; microphone and audio start in the background
        // so a slow permission prompt can never leave the dialog stuck on "Connecting".
        let hasAudio = false;
        for (const participant of room.remoteParticipants.values()) {
          for (const publication of participant.trackPublications.values()) {
            if (publication.kind === Track.Kind.Audio && publication.isSubscribed) {
              hasAudio = true;
            }
          }
        }
        audioReadyRef.current = hasAudio;
        setAgentPresent(room.remoteParticipants.size > 0);
        setStatus("waiting");

        // The click that opened this dialog is the user gesture browsers need
        // for autoplay. Start audio immediately and surface a button if the
        // browser still blocks it, instead of silently playing nothing.
        void room
          .startAudio()
          .then(() => {
            if (!room.canPlaybackAudio) setAudioBlocked(true);
          })
          .catch(() => setAudioBlocked(true));
        void room.localParticipant.setMicrophoneEnabled(true).catch(() => {
          setError("Microphone could not start. Allow microphone access in the browser and try again.");
        });
      } catch (cause) {
        if (cancelled) return;
        const raw = cause instanceof Error ? cause.message : "Could not start the call.";
        const message = raw.toLowerCase().includes("cancelled")
          ? "LiveKit cancelled the connection. This is usually a firewall/VPN issue. Click Retry, or open the room in a new tab."
          : raw.includes("Permission") || raw.includes("NotAllowed")
            ? "Microphone permission was blocked. Allow the microphone in Chrome and try again."
            : raw;
        setError(message);
        setStatus("error");
      }
    };

    void start();

    return () => {
      cancelled = true;
      void cleanup();
    };
  }, [open, agentId, leadId, cleanup, attempt, forceRelay]);

  // Timer + agent presence
  React.useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      setSeconds((value) => value + 1);
      const room = roomRef.current;
      if (room) {
        const present = room.remoteParticipants.size > 0;
        setAgentPresent(present);
        setStatus((current) => {
          if (current === "waiting" && present && audioReadyRef.current) return "live";
          if (current === "live" && (!present || !audioReadyRef.current)) return "waiting";
          return current;
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  const endCall = async () => {
    setStatus("ended");
    await cleanup();
    onOpenChange(false);
    // Give the agent a moment to post call.ended, then refresh the lists.
    window.setTimeout(() => router.refresh(), 1500);
  };

  const toggleMute = async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !muted;
    await room.localParticipant.setMicrophoneEnabled(!next);
    setMuted(next);
  };

  const enableAudio = async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.startAudio();
      setAudioBlocked(!room.canPlaybackAudio);
    } catch {
      setAudioBlocked(true);
    }
  };

  const statusMeta: Record<Status, { label: string; tone: "muted" | "info" | "success" | "danger" }> = {
    idle: { label: "Starting", tone: "muted" },
    connecting: { label: "Connecting", tone: "info" },
    waiting: { label: "Waiting for agent", tone: "info" },
    live: { label: "Live", tone: "success" },
    ended: { label: "Ended", tone: "muted" },
    error: { label: "Failed", tone: "danger" },
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : void endCall())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AudioLines className="size-4 text-primary" /> Test call
          </DialogTitle>
          <DialogDescription>{agentName}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface-muted/30 px-4 py-6">
          <div
            className={cn(
              "relative grid size-20 place-items-center rounded-full",
              status === "live"
                ? "bg-success-soft text-success-foreground"
                : status === "error"
                  ? "bg-danger-soft text-danger-foreground"
                  : "bg-primary-soft text-primary-soft-foreground",
            )}
          >
            {status === "connecting" ? (
              <Loader2 className="size-7 animate-spin" />
            ) : status === "live" ? (
              <Radio className="size-7" />
            ) : (
              <Mic className="size-7" />
            )}
            {status === "live" ? (
              <span className="absolute inset-0 animate-ping rounded-full border-2 border-success/30" />
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Badge tone={statusMeta[status].tone} size="lg">
              {statusMeta[status].label}
            </Badge>
            <span className="tabular text-[13px] text-muted-foreground">{formatClock(seconds)}</span>
          </div>

          <p className="text-center text-[11.5px] text-muted-foreground">
            {status === "connecting" && "Creating a LiveKit room and joining… the first connection can take 10–20s on some networks."}
            {status === "waiting" &&
              (agentPresent
                ? "Agent joined — setting up audio… this can take a few seconds."
                : "You are in the room. The agent joins in a few seconds.")}
            {status === "live" && "Speak in Telugu or English. The agent is listening."}
            {status === "ended" && "Call ended."}
            {status === "error" && "The call could not start."}
          </p>

          {roomName ? (
            <p className="font-mono text-[10px] text-subtle-foreground">{roomName}</p>
          ) : null}
          {meetUrl ? (
            <a
              href={meetUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[10.5px] font-medium text-primary hover:underline"
            >
              Trouble connecting? Open the room in a new tab
            </a>
          ) : null}
          {audioBlocked ? (
            <Button variant="outline" size="sm" onClick={enableAudio}>
              <Mic /> Click to enable agent audio
            </Button>
          ) : null}
        </div>

        {error ? (
          <Alert tone="danger" title="Could not start the call" icon={TriangleAlert}>
            {error}
          </Alert>
        ) : null}

        <div ref={audioRef} className="hidden" aria-hidden />

        <div className="flex items-center gap-2">
          {status === "error" ? (
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => {
                setForceRelay(true);
                setAttempt((value) => value + 1);
              }}
            >
              <RotateCcw /> Retry
            </Button>
          ) : (
            <Button
              variant="outline"
              className="flex-1"
              onClick={toggleMute}
              disabled={status === "connecting"}
            >
              {muted ? <MicOff /> : <Mic />} {muted ? "Unmute" : "Mute"}
            </Button>
          )}
          <Button variant="destructive" className="flex-1" onClick={endCall}>
            <PhoneOff /> End call
          </Button>
        </div>

        <p className="text-center text-[10.5px] text-subtle-foreground">
          Test calls are marked as tests and excluded from reports. The transcript appears under Calls after you
          hang up.
        </p>
      </DialogContent>
    </Dialog>
  );
}
