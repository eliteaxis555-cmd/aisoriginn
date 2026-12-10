"use client";

import * as React from "react";
import { Loader2, Mic, MicOff, Phone, PhoneOff, Radio, RotateCcw, ShieldCheck } from "lucide-react";
import { Room, RoomEvent, Track, type RoomOptions } from "livekit-client";

type Status = "idle" | "connecting" | "live" | "ended" | "error";

function clock(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function DemoCall({ agentName, maxSeconds }: { agentName: string; maxSeconds: number }) {
  const [status, setStatus] = React.useState<Status>("idle");
  const [seconds, setSeconds] = React.useState(0);
  const [muted, setMuted] = React.useState(false);
  const [error, setError] = React.useState("");
  const [agentPresent, setAgentPresent] = React.useState(false);
  const [needsAudio, setNeedsAudio] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [needsCode, setNeedsCode] = React.useState(false);

  const roomRef = React.useRef<Room | null>(null);
  const audioRef = React.useRef<HTMLDivElement | null>(null);
  const audioReadyRef = React.useRef(false);
  const endedRef = React.useRef(false);

  const cleanup = React.useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    audioReadyRef.current = false;
    if (room) {
      try {
        await room.disconnect();
      } catch {
        // already gone
      }
    }
    audioRef.current?.replaceChildren();
  }, []);

  React.useEffect(() => () => void cleanup(), [cleanup]);

  React.useEffect(() => {
    if (status !== "live") return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  React.useEffect(() => {
    if (status !== "live") return;
    if (seconds < maxSeconds) return;
    void end("time");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, maxSeconds, status]);

  async function end(reason: "user" | "time" = "user") {
    if (endedRef.current) return;
    endedRef.current = true;
    await cleanup();
    setStatus("ended");
    setAgentPresent(false);
    setError(reason === "time" ? `The demo call ended after ${Math.round(maxSeconds / 60)} minutes.` : "");
  }

  async function start() {
    setStatus("connecting");
    setError("");
    setSeconds(0);
    setMuted(false);
    setNeedsAudio(false);
    setAgentPresent(false);
    endedRef.current = false;

    try {
      const response = await fetch("/api/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const rawText = await response.text();
      let payload: {
        url?: string;
        token?: string;
        error?: string;
        message?: string;
      } = {};
      if (rawText) {
        try {
          payload = JSON.parse(rawText) as typeof payload;
        } catch {
          throw new Error(`Token endpoint returned non-JSON (HTTP ${response.status}).`);
        }
      }
      if (response.status === 401) {
        setNeedsCode(true);
        throw new Error("Enter the access code to start the demo.");
      }
      if (!response.ok || !payload.url || !payload.token) {
        throw new Error(
          payload.message ?? payload.error ?? `Could not start the call (HTTP ${response.status}).`,
        );
      }

      const attachAudioTrack = (track: Track) => {
        if (track.kind !== Track.Kind.Audio) return;
        audioReadyRef.current = true;
        if (audioRef.current) {
          const element = track.attach();
          element.autoplay = true;
          audioRef.current.appendChild(element);
          void element.play().catch(() => setNeedsAudio(true));
        }
      };

      const makeRoom = (options?: RoomOptions) => {
        const room = new Room({ adaptiveStream: true, dynacast: true, ...options });
        room.on(RoomEvent.TrackSubscribed, (track) => attachAudioTrack(track));
        room.on(RoomEvent.TrackUnsubscribed, (track) => {
          track.detach().forEach((element) => element.remove());
        });
        room.on(RoomEvent.ParticipantConnected, () => {
          if (roomRef.current === room) setAgentPresent(true);
        });
        room.on(RoomEvent.ParticipantDisconnected, () => {
          if (roomRef.current === room) setAgentPresent(room.remoteParticipants.size > 0);
        });
        room.on(RoomEvent.Disconnected, () => {
          if (roomRef.current === room) void end("user");
        });
        return room;
      };

      const connectWithTimeout = async (
        room: Room,
        url: string,
        token: string,
        options?: { rtcConfig?: RTCConfiguration },
        timeoutMs = 15000,
      ) => {
        let timerId: number | undefined;
        try {
          await Promise.race([
            room.connect(url, token, options),
            new Promise((_, reject) => {
              timerId = window.setTimeout(
                () => reject(new Error("Timed out connecting to LiveKit. Check your network and try again.")),
                timeoutMs,
              );
            }),
          ]);
        } finally {
          if (timerId !== undefined) window.clearTimeout(timerId);
        }
      };

      let room = makeRoom();
      roomRef.current = room;

      try {
        await connectWithTimeout(room, payload.url, payload.token, undefined, 12000);
      } catch {
        // Retry over TURN relay in case direct UDP/ICE is blocked by a firewall.
        roomRef.current = null;
        await room.disconnect().catch(() => undefined);
        room = makeRoom();
        roomRef.current = room;
        await connectWithTimeout(
          room,
          payload.url,
          payload.token,
          { rtcConfig: { iceTransportPolicy: "relay" } },
          15000,
        );
      }

      for (const participant of room.remoteParticipants.values()) {
        for (const publication of participant.trackPublications.values()) {
          if (publication.track && publication.kind === Track.Kind.Audio && publication.isSubscribed) {
            attachAudioTrack(publication.track);
          }
        }
      }

      setAgentPresent(room.remoteParticipants.size > 0);
      setStatus("live");

      void room
        .startAudio()
        .then(() => setNeedsAudio(!room.canPlaybackAudio))
        .catch(() => setNeedsAudio(true));

      try {
        await room.localParticipant.setMicrophoneEnabled(true);
      } catch {
        setError("Allow the microphone in your browser, then try again.");
      }
    } catch (cause) {
      await cleanup();
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Could not start the call.");
    }
  }

  async function toggleMute() {
    const room = roomRef.current;
    if (!room) return;
    const next = !muted;
    await room.localParticipant.setMicrophoneEnabled(!next);
    setMuted(next);
  }

  async function enableAudio() {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.startAudio();
      setNeedsAudio(!room.canPlaybackAudio);
    } catch {
      setNeedsAudio(true);
    }
  }

  const live = status === "live";

  return (
    <div className="w-full max-w-md rounded-3xl border border-white/10 bg-white/5 p-6 shadow-2xl backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
            <Radio className="size-4" />
          </span>
          <div>
            <p className="text-sm font-semibold text-white">{agentName}</p>
            <p className="text-[11px] text-white/50">Telugu · Real estate</p>
          </div>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${
            live
              ? "bg-emerald-400/15 text-emerald-300"
              : status === "error"
                ? "bg-rose-400/15 text-rose-300"
                : "bg-white/10 text-white/60"
          }`}
        >
          {live ? "Live" : status === "connecting" ? "Connecting" : status === "error" ? "Failed" : status === "ended" ? "Ended" : "Ready"}
        </span>
      </div>

      <div className="mt-6 flex flex-col items-center gap-4">
        <div className="relative grid size-28 place-items-center">
          {live ? (
            <>
              <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/20" />
              <span className="absolute inset-3 rounded-full border border-emerald-300/30" />
            </>
          ) : null}
          <span
            className={`relative grid size-20 place-items-center rounded-full ${
              live ? "bg-emerald-400 text-emerald-950" : "bg-white/10 text-white"
            }`}
          >
            {status === "connecting" ? (
              <Loader2 className="size-7 animate-spin" />
            ) : live ? (
              <Radio className="size-7" />
            ) : (
              <Phone className="size-7" />
            )}
          </span>
        </div>

        <p className="tabular-nums text-2xl font-semibold text-white">{clock(seconds)}</p>

        <p className="min-h-[2.5rem] text-center text-xs leading-relaxed text-white/60">
          {status === "idle" && "Click below and allow the microphone. Priya will greet you in Telugu."}
          {status === "connecting" && "Opening a secure audio room…"}
          {live && (agentPresent ? "Priya is listening — speak naturally." : "Connected. Priya joins in a moment.")}
          {status === "ended" && "Thanks for trying Priya."}
          {status === "error" && "The call could not start."}
        </p>

        {needsAudio ? (
          <button
            onClick={() => void enableAudio()}
            className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-slate-900"
          >
            Enable agent audio
          </button>
        ) : null}
      </div>

      <div ref={audioRef} className="hidden" aria-hidden />

      {status === "idle" || status === "error" || status === "ended" ? (
        <div className="mt-6 space-y-3">
          {needsCode ? (
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Access code"
              className="w-full rounded-xl border border-white/15 bg-black/20 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-emerald-300/50 focus:outline-none"
            />
          ) : null}
          <button
            onClick={() => void start()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-3 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-300 disabled:opacity-60"
          >
            {status === "ended" || status === "error" ? <RotateCcw className="size-4" /> : <Phone className="size-4" />}
            {status === "ended" || status === "error" ? "Call again" : "Talk to Priya"}
          </button>
          <p className="text-center text-[10px] text-white/40">
            {Math.round(maxSeconds / 60)}-minute demo · no app or signup
          </p>
        </div>
      ) : (
        <div className="mt-6 flex gap-3">
          <button
            onClick={() => void toggleMute()}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 px-4 py-3 text-sm font-medium text-white transition hover:bg-white/10"
          >
            {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            {muted ? "Unmute" : "Mute"}
          </button>
          <button
            onClick={() => void end("user")}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-500 px-4 py-3 text-sm font-semibold text-white transition hover:bg-rose-400"
          >
            <PhoneOff className="size-4" /> End
          </button>
        </div>
      )}

      {error ? <p className="mt-4 text-center text-[11px] text-rose-300">{error}</p> : null}

      <div className="mt-6 flex items-center justify-center gap-1.5 text-[10px] text-white/35">
        <ShieldCheck className="size-3" /> Demo calls are marked as tests and never called back.
      </div>
    </div>
  );
}
