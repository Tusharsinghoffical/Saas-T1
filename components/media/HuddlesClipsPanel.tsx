"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Video,
  Mic,
  MicOff,
  PhoneOff,
  PhoneCall,
  Play,
  ShieldAlert,
  Lock,
  Loader2,
  Square,
  CheckCircle2,
  Users,
  Trash2,
} from "lucide-react";
import { fetchWithSession } from "@/lib/http/authFetch";
import { createClient, subscribeRealtimeChannel } from "@/infrastructure/supabase/supabaseClient";

interface Huddle {
  id: string;
  channelId: string | null;
  startedBy: string;
  startedAt: string;
}

interface EphemeralClip {
  id: string;
  senderId: string;
  channelId: string | null;
  dmRecipientId: string | null;
  mimeType: string;
  durationSec: number;
  expiresAt: string;
}

interface ChannelOption {
  id: string;
  name: string;
}

interface MemberOption {
  id: string;
  fullName: string;
  email: string;
}

interface RemotePeerAudio {
  peerId: string;
  stream: MediaStream;
}

const CONSENT_STORAGE_KEY = "tasq_ephemeral_media_consent_v1";

function pickSupportedRecorderMime(): { recorderMime: string; baseMime: string } {
  if (typeof MediaRecorder === "undefined") {
    return { recorderMime: "audio/webm", baseMime: "audio/webm" };
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg",
  ];
  for (const candidate of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === "function" &&
      MediaRecorder.isTypeSupported(candidate)
    ) {
      return {
        recorderMime: candidate,
        baseMime: candidate.split(";")[0].trim(),
      };
    }
  }
  return { recorderMime: "", baseMime: "audio/webm" };
}

function RemoteAudioTrack({ stream }: { stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.srcObject = stream;
      el.play().catch(() => {});
    }
  }, [stream]);
  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}

export function HuddlesClipsPanel({
  role,
  channelId,
}: {
  role?: "admin" | "manager" | "employee";
  channelId?: string;
}) {
  const [huddles, setHuddles] = useState<Huddle[]>([]);
  const [clips, setClips] = useState<EphemeralClip[]>([]);
  const [channels, setChannels] = useState<ChannelOption[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [targetType, setTargetType] = useState<"channel" | "dm">("channel");
  const [targetChannelId, setTargetChannelId] = useState(channelId || "");
  const [targetDmUserId, setTargetDmUserId] = useState("");
  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [currentUserRole, setCurrentUserRole] = useState<string>(role || "");
  const [currentOrgId, setCurrentOrgId] = useState<string>("");

  const [featureDisabled, setFeatureDisabled] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [isStartingHuddle, setIsStartingHuddle] = useState(false);
  const [busyHuddleId, setBusyHuddleId] = useState<string | null>(null);

  const [consentAccepted, setConsentAccepted] = useState(false);
  const [showAllClips, setShowAllClips] = useState(true);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [playbackMime, setPlaybackMime] = useState<string>("audio/webm");
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [playbackToken, setPlaybackToken] = useState<string | null>(null);

  const [activeHuddleId, setActiveHuddleId] = useState<string | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [remotePeers, setRemotePeers] = useState<RemotePeerAudio[]>([]);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartedAtRef = useRef<number>(0);
  const recorderMimeRef = useRef<string>("audio/webm");

  // WebRTC Refs
  const localPeerIdRef = useRef<string>(
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const signalChannelRef = useRef<any>(null);

  // Restore saved consent preference
  useEffect(() => {
    try {
      if (localStorage.getItem(CONSENT_STORAGE_KEY) === "1") {
        setConsentAccepted(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const acknowledgeConsent = (accepted: boolean) => {
    setConsentAccepted(accepted);
    try {
      if (accepted) {
        localStorage.setItem(CONSENT_STORAGE_KEY, "1");
      } else {
        localStorage.removeItem(CONSENT_STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
  };

  // Timer while recording
  useEffect(() => {
    if (!isRecording) {
      setRecordSeconds(0);
      return;
    }
    const id = setInterval(() => {
      setRecordSeconds(Math.floor((Date.now() - recordStartedAtRef.current) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, [isRecording]);

  const broadcastSync = useCallback(() => {
    try {
      if (typeof BroadcastChannel !== "undefined") {
        const bc = new BroadcastChannel("tasq_media_sync");
        bc.postMessage({ type: "MEDIA_UPDATED", ts: Date.now() });
        bc.close();
      }
    } catch {
      // Ignore
    }
  }, []);

  const teardownWebRtc = useCallback(() => {
    for (const pc of peerConnectionsRef.current.values()) {
      try {
        pc.close();
      } catch {}
    }
    peerConnectionsRef.current.clear();

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }

    if (signalChannelRef.current) {
      try {
        signalChannelRef.current.send({
          type: "broadcast",
          event: "huddle-signal",
          payload: {
            type: "peer-leave",
            from: localPeerIdRef.current,
          },
        });
        const supabase = createClient();
        supabase.removeChannel(signalChannelRef.current);
      } catch {}
      signalChannelRef.current = null;
    }

    setRemotePeers([]);
    setIsMicMuted(false);
    setActiveHuddleId(null);
  }, []);

  // Load current user profile + channels + members once on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [meRes, chanRes, memRes] = await Promise.all([
          fetchWithSession("/api/v1/user/profile", { cache: "no-store" }),
          fetchWithSession("/api/v1/chat/channels", { cache: "no-store" }),
          fetchWithSession("/api/v1/org/members", { cache: "no-store" }),
        ]);

        if (!mounted) return;

        if (meRes.ok) {
          const meJson = await meRes.json().catch(() => ({}));
          if (meJson?.data?.id) setCurrentUserId(meJson.data.id);
          if (meJson?.data?.role) setCurrentUserRole(meJson.data.role);
          if (meJson?.data?.orgId) setCurrentOrgId(meJson.data.orgId);
        }

        let loadedChannels: ChannelOption[] = [];
        if (chanRes.ok) {
          const chanJson = await chanRes.json().catch(() => ({}));
          loadedChannels = Array.isArray(chanJson?.data)
            ? chanJson.data.map((c: any) => ({ id: c.id, name: c.name }))
            : [];
          setChannels(loadedChannels);
        }

        let loadedMembers: MemberOption[] = [];
        if (memRes.ok) {
          const memJson = await memRes.json().catch(() => ({}));
          loadedMembers = Array.isArray(memJson?.data)
            ? memJson.data.map((m: any) => ({
                id: m.id,
                fullName: m.fullName || m.email || "Teammate",
                email: m.email || "",
              }))
            : [];
          setMembers(loadedMembers);
        }

        if (!channelId) {
          if (loadedChannels.length > 0) {
            setTargetType("channel");
            setTargetChannelId(loadedChannels[0].id);
          } else if (loadedMembers.length > 0) {
            setTargetType("dm");
            setTargetDmUserId(loadedMembers[0].id);
          }
        }
      } catch {
        // Non-fatal metadata fetch errors
      }
    })();

    return () => {
      mounted = false;
    };
  }, [channelId]);

  const loadData = useCallback(async () => {
    setErrorMsg(null);
    const qs =
      !showAllClips && targetType === "channel" && targetChannelId
        ? `?channelId=${encodeURIComponent(targetChannelId)}`
        : "";
    try {
      const [hRes, cRes] = await Promise.all([
        fetchWithSession("/api/v1/media/huddles", { cache: "no-store" }),
        fetchWithSession(`/api/v1/media/clips${qs}`, { cache: "no-store" }),
      ]);
      const hJson = await hRes.json().catch(() => ({}));
      const cJson = await cRes.json().catch(() => ({}));

      if (hRes.status === 403 && cRes.status === 403) {
        setFeatureDisabled(true);
      } else {
        setFeatureDisabled(false);
        if (!hRes.ok && hRes.status !== 401 && hRes.status !== 403) {
          setErrorMsg(hJson?.error || "Failed to load active calls.");
        } else if (!cRes.ok && cRes.status !== 401 && cRes.status !== 403) {
          setErrorMsg(cJson?.error || "Failed to load ephemeral clips.");
        }
        const activeList: Huddle[] = Array.isArray(hJson.data) ? hJson.data : [];
        setHuddles(activeList);
        // If our active huddle disappeared because someone else ended it, tear down WebRTC cleanly
        if (activeHuddleId && !activeList.some((h) => h.id === activeHuddleId)) {
          teardownWebRtc();
          setStatusMsg("Call ended.");
        }
        setClips(Array.isArray(cJson.data) ? cJson.data : []);
      }
    } catch {
      setErrorMsg("Unable to sync Quick Calls & Clips right now.");
    } finally {
      setIsLoading(false);
    }
  }, [showAllClips, targetType, targetChannelId, activeHuddleId, teardownWebRtc]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Realtime sync across org tabs and members
  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("tasq_media_sync");
      bc.onmessage = (ev) => {
        if (ev.data?.type === "MEDIA_UPDATED") {
          loadData();
        }
      };
    }

    const unsubscribe = subscribeRealtimeChannel((supabase) =>
      supabase
        .channel(`media-sync-${currentOrgId || "global"}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "huddles" },
          () => {
            loadData();
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "ephemeral_media" },
          () => {
            loadData();
          }
        )
        .subscribe()
    );

    const pollId = setInterval(() => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        !isRecording
      ) {
        loadData();
      }
    }, 6000);

    return () => {
      clearInterval(pollId);
      if (bc) bc.close();
      unsubscribe();
    };
  }, [currentOrgId, isRecording, loadData]);

  // Cleanup WebRTC and MediaRecorder on unmount
  useEffect(() => {
    return () => {
      teardownWebRtc();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
    };
  }, [teardownWebRtc]);

  const startWebRtcSession = useCallback(
    async (huddleId: string) => {
      teardownWebRtc();
      setActiveHuddleId(huddleId);

      // Try capturing microphone; degrade cleanly to listen-only if mic denied or headless
      let localStream: MediaStream | null = null;
      if (
        typeof navigator !== "undefined" &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function"
      ) {
        try {
          localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          localStreamRef.current = localStream;
        } catch {
          setStatusMsg("Joined call in listen-only mode (microphone unavailable or denied).");
        }
      }

      if (typeof RTCPeerConnection === "undefined") {
        return;
      }

      const supabase = createClient();
      const myPeerId = localPeerIdRef.current;

      const createPeerConnection = (remotePeerId: string): RTCPeerConnection => {
        const existing = peerConnectionsRef.current.get(remotePeerId);
        if (existing) return existing;

        const pc = new RTCPeerConnection({
          iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
          ],
        });

        if (localStream) {
          localStream.getTracks().forEach((track) => {
            pc.addTrack(track, localStream!);
          });
        }

        pc.onicecandidate = (event) => {
          if (event.candidate && signalChannelRef.current) {
            signalChannelRef.current.send({
              type: "broadcast",
              event: "huddle-signal",
              payload: {
                type: "ice",
                from: myPeerId,
                to: remotePeerId,
                candidate: event.candidate,
              },
            });
          }
        };

        pc.ontrack = (event) => {
          const [remoteStream] = event.streams;
          if (!remoteStream) return;
          setRemotePeers((prev) => {
            if (prev.some((p) => p.peerId === remotePeerId)) return prev;
            return [...prev, { peerId: remotePeerId, stream: remoteStream }];
          });
        };

        pc.onconnectionstatechange = () => {
          if (
            pc.connectionState === "failed" ||
            pc.connectionState === "closed" ||
            pc.connectionState === "disconnected"
          ) {
            setRemotePeers((prev) => prev.filter((p) => p.peerId !== remotePeerId));
          }
        };

        peerConnectionsRef.current.set(remotePeerId, pc);
        return pc;
      };

      const channel = supabase.channel(`huddle:${huddleId}`, {
        config: { broadcast: { self: false } },
      });

      channel.on("broadcast", { event: "huddle-signal" }, async ({ payload }) => {
        if (!payload || payload.from === myPeerId) return;
        if (payload.to && payload.to !== myPeerId) return;

        try {
          if (payload.type === "peer-join") {
            const pc = createPeerConnection(payload.from);
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            await pc.setLocalDescription(offer);
            channel.send({
              type: "broadcast",
              event: "huddle-signal",
              payload: {
                type: "offer",
                from: myPeerId,
                to: payload.from,
                sdp: offer,
              },
            });
          } else if (payload.type === "offer") {
            const pc = createPeerConnection(payload.from);
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            channel.send({
              type: "broadcast",
              event: "huddle-signal",
              payload: {
                type: "answer",
                from: myPeerId,
                to: payload.from,
                sdp: answer,
              },
            });
          } else if (payload.type === "answer") {
            const pc = peerConnectionsRef.current.get(payload.from);
            if (pc && pc.signalingState !== "stable") {
              await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            }
          } else if (payload.type === "ice" && payload.candidate) {
            const pc = peerConnectionsRef.current.get(payload.from);
            if (pc) {
              await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            }
          } else if (payload.type === "peer-leave") {
            const pc = peerConnectionsRef.current.get(payload.from);
            if (pc) {
              pc.close();
              peerConnectionsRef.current.delete(payload.from);
            }
            setRemotePeers((prev) => prev.filter((p) => p.peerId !== payload.from));
          }
        } catch {
          // Ignore transient signaling race conditions
        }
      });

      signalChannelRef.current = channel;
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          channel.send({
            type: "broadcast",
            event: "huddle-signal",
            payload: { type: "peer-join", from: myPeerId },
          });
        }
      });
    },
    [teardownWebRtc]
  );

  const toggleMute = () => {
    if (!localStreamRef.current) return;
    const nextMuted = !isMicMuted;
    localStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMicMuted(nextMuted);
  };

  const handleStartHuddle = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!consentAccepted) {
      setErrorMsg("Please tick the Ephemeral Media consent box below first.");
      return;
    }
    const chosenChannel =
      targetType === "channel" && targetChannelId.trim().length > 0
        ? targetChannelId.trim()
        : null;

    setIsStartingHuddle(true);
    try {
      const res = await fetchWithSession("/api/v1/media/huddles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId: chosenChannel }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to start huddle.");
        return;
      }
      setStatusMsg("Live P2P Quick Call started. Share with teammates to connect.");
      if (json.data?.id) {
        await startWebRtcSession(json.data.id);
      }
      broadcastSync();
      await loadData();
    } catch {
      setErrorMsg("Network error while starting Quick Call.");
    } finally {
      setIsStartingHuddle(false);
    }
  };

  const handleHuddleAction = async (huddleId: string, action: "join" | "leave" | "end") => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (action === "join" && !consentAccepted) {
      setErrorMsg("Please tick the Ephemeral Media consent box first.");
      return;
    }

    setBusyHuddleId(huddleId);
    try {
      const res = await fetchWithSession("/api/v1/media/huddles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ huddleId, action }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        const message: string = json?.error || `Failed to ${action} huddle.`;
        // Remove stale huddle immediately if it already ended
        if (res.status === 400 || res.status === 404 || message.toLowerCase().includes("ended")) {
          setHuddles((prev) => prev.filter((h) => h.id !== huddleId));
          if (activeHuddleId === huddleId) {
            teardownWebRtc();
          }
          broadcastSync();
          await loadData();
        }
        setErrorMsg(message);
        return;
      }

      if (action === "join") {
        setStatusMsg("Connected to P2P audio call.");
        await startWebRtcSession(huddleId);
      } else {
        if (activeHuddleId === huddleId) {
          teardownWebRtc();
        }
        if (action === "end") {
          setHuddles((prev) => prev.filter((h) => h.id !== huddleId));
          setStatusMsg("Quick Call ended for everyone.");
        } else {
          setStatusMsg("You left the Quick Call.");
        }
      }

      broadcastSync();
      await loadData();
    } catch {
      setErrorMsg("Network error communicating with Quick Calls server.");
    } finally {
      setBusyHuddleId(null);
    }
  };

  const handleStartRecording = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!consentAccepted) {
      setErrorMsg("Please tick the Ephemeral Media consent box first.");
      return;
    }

    let chosenChannelId =
      targetType === "channel" && targetChannelId.trim() ? targetChannelId.trim() : null;
    let chosenDmId =
      targetType === "dm" && targetDmUserId.trim() ? targetDmUserId.trim() : null;

    if (!chosenChannelId && !chosenDmId) {
      if (targetType === "channel" && channels.length > 0) {
        chosenChannelId = channels[0].id;
      } else if (members.length > 0) {
        chosenDmId = members[0].id;
      } else if (currentUserId) {
        chosenDmId = currentUserId;
      }
    }

    if (!chosenChannelId && !chosenDmId) {
      setErrorMsg(
        "Please pick a Channel or Teammate first (or create a channel in Team Chat)."
      );
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function" ||
      typeof MediaRecorder === "undefined"
    ) {
      setErrorMsg("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const { recorderMime, baseMime } = pickSupportedRecorderMime();
      recorderMimeRef.current = baseMime;

      const recorder = recorderMime
        ? new MediaRecorder(stream, { mimeType: recorderMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recordStartedAtRef.current = Date.now();
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recorderMimeRef.current || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size < 100) {
          setErrorMsg("Recording was empty. Please speak into your microphone and try again.");
          return;
        }
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - recordStartedAtRef.current) / 1000)
        );

        setIsUploading(true);
        try {
          const res = await fetchWithSession("/api/v1/media/clips", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              channelId: chosenChannelId,
              dmRecipientId: chosenDmId,
              mimeType: mime,
              sizeBytes: Math.max(1, blob.size),
              durationSec,
              deletePolicy: "all_played_or_ttl",
              ttlHours: 24,
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) {
            setErrorMsg(json?.error || "Failed to initialize clip upload.");
            return;
          }
          if (!json.data?.uploadUrl) {
            setErrorMsg("Storage upload URL missing from server response.");
            return;
          }

          const uploadRes = await fetch(json.data.uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": mime },
            body: blob,
          });
          if (!uploadRes.ok) {
            setErrorMsg(
              `Clip upload to storage failed (HTTP ${uploadRes.status}). Please retry.`
            );
            return;
          }

          setStatusMsg(
            "Ephemeral clip uploaded. It will auto-delete after recipients play or TTL expires."
          );
          broadcastSync();
          await loadData();
        } catch {
          setErrorMsg("Failed to upload voice clip.");
        } finally {
          setIsUploading(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMsg("Microphone permission denied or unavailable in this browser.");
    }
  };

  const handleStopRecording = () => {
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
  };

  const handlePlayClip = async (clip: EphemeralClip) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetchWithSession(
        `/api/v1/media/clips?playClipId=${encodeURIComponent(clip.id)}`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Clip expired or unavailable.");
        await loadData();
        return;
      }
      setPlayingClipId(clip.id);
      setPlaybackMime(clip.mimeType || "audio/webm");
      setPlaybackUrl(json.data.playbackUrl);
      setPlaybackToken(json.data.playbackToken);
    } catch {
      setErrorMsg("Failed to fetch clip playback stream.");
    }
  };

  const handlePlaybackEnded = async () => {
    if (!playingClipId || !playbackToken) return;
    try {
      const res = await fetchWithSession("/api/v1/media/clips", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clipId: playingClipId, playbackToken }),
      });
      const json = await res.json().catch(() => ({}));
      if (json?.data?.deleted) {
        setStatusMsg("Playback complete — clip auto-deleted from server.");
      } else {
        setStatusMsg("Playback recorded.");
      }
    } catch {
      // Ignore cleanup error
    } finally {
      setPlaybackUrl(null);
      setPlayingClipId(null);
      setPlaybackToken(null);
      broadcastSync();
      await loadData();
    }
  };

  const handleDeleteClip = async (clipId: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetchWithSession(
        `/api/v1/media/clips?clipId=${encodeURIComponent(clipId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Could not delete clip.");
      }
      if (playingClipId === clipId) {
        if (playbackUrl) URL.revokeObjectURL(playbackUrl);
        setPlaybackUrl(null);
        setPlayingClipId(null);
        setPlaybackToken(null);
      }
      setClips((prev) => prev.filter((c) => c.id !== clipId));
      setStatusMsg("Voice clip deleted.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not delete clip.");
    }
  };

  if (featureDisabled) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-amber-200">
        <div className="flex items-center gap-2 font-semibold">
          <Lock className="h-4 w-4" />
          Quick Calls & Clips is turned off
        </div>
        <p className="mt-1 text-xs opacity-80">
          Turn on `ephemeral_huddles` and `ephemeral_clips` in Company Settings to use live calls and voice clips.
        </p>
      </div>
    );
  }

  const canEndHuddle = (h: Huddle) =>
    h.startedBy === currentUserId ||
    currentUserRole === "admin" ||
    currentUserRole === "manager";

  return (
    <div className="space-y-6">
      {/* Hidden Remote Peer Audio Streams */}
      {remotePeers.map((peer) => (
        <RemoteAudioTrack key={peer.peerId} stream={peer.stream} />
      ))}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
            <Video className="h-5 w-5 text-indigo-500" />
            Quick Calls & Ephemeral Clips
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live WebRTC audio huddles (zero server recording, zero AI) & auto-deleting voice clips.
          </p>
        </div>

        <button
          type="button"
          onClick={handleStartHuddle}
          disabled={isStartingHuddle}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {isStartingHuddle ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <PhoneCall className="h-3.5 w-3.5" />
          )}
          Start Quick Call
        </button>
      </div>

      {/* Persistent Consent Notice */}
      <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
        <input
          type="checkbox"
          checked={consentAccepted}
          onChange={(e) => acknowledgeConsent(e.target.checked)}
          className="mt-0.5 rounded border-amber-400"
        />
        <span className="flex items-start gap-1.5">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span>
            <strong>Privacy Notice:</strong> Quick Calls use peer-to-peer WebRTC (never recorded or transcribed). Clips auto-delete after playback or TTL expiry.
          </span>
        </span>
      </label>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-300">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {statusMsg}
        </div>
      )}

      {/* Active Call Control Bar */}
      {activeHuddleId && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4">
          <div className="flex items-center gap-3">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
            </span>
            <div>
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                Connected to Quick Call ({activeHuddleId.slice(0, 8)})
              </p>
              <p className="flex items-center gap-1 text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                <Users className="h-3 w-3" />
                {remotePeers.length + 1} active participant{remotePeers.length === 0 ? "" : "s"} in audio mesh
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white transition ${
                isMicMuted ? "bg-amber-600 hover:bg-amber-500" : "bg-slate-700 hover:bg-slate-600"
              }`}
            >
              {isMicMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              {isMicMuted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={() => handleHuddleAction(activeHuddleId, "leave")}
              disabled={busyHuddleId === activeHuddleId}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
            >
              Leave
            </button>
            {huddles.find((h) => h.id === activeHuddleId && canEndHuddle(h)) && (
              <button
                type="button"
                onClick={() => handleHuddleAction(activeHuddleId, "end")}
                disabled={busyHuddleId === activeHuddleId}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                End Call
              </button>
            )}
          </div>
        </div>
      )}

      {/* Target Destination Picker */}
      {!channelId && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/60">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Target Scope:
          </span>
          <div className="flex rounded-lg border border-slate-200 p-0.5 text-xs dark:border-slate-700">
            <button
              type="button"
              onClick={() => setTargetType("channel")}
              className={`rounded-md px-2.5 py-1 font-medium ${
                targetType === "channel"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              Channel
            </button>
            <button
              type="button"
              onClick={() => setTargetType("dm")}
              className={`rounded-md px-2.5 py-1 font-medium ${
                targetType === "dm"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              Direct Teammate
            </button>
          </div>

          {targetType === "channel" ? (
            <select
              value={targetChannelId}
              onChange={(e) => setTargetChannelId(e.target.value)}
              className="w-full sm:w-auto sm:min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="">Org-wide Quick Call (no specific channel)</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.name}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={targetDmUserId}
              onChange={(e) => setTargetDmUserId(e.target.value)}
              className="w-full sm:w-auto sm:min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="">Select teammate or self-note...</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                  {m.id === currentUserId ? " (Self / Note)" : m.email ? ` (${m.email})` : ""}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Active Huddles */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Active Quick Calls ({huddles.length})
          </h2>

          {isLoading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading active calls...
            </div>
          ) : (
            <div className="space-y-2">
              {huddles.map((h) => {
                const isJoined = activeHuddleId === h.id;
                const isBusy = busyHuddleId === h.id;
                return (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        Quick Call {h.id.slice(0, 8)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Started {new Date(h.startedAt).toLocaleTimeString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!isJoined ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleHuddleAction(h.id, "join")}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
                        >
                          {isBusy ? "..." : "Join"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleHuddleAction(h.id, "leave")}
                          className="rounded-lg bg-slate-700 px-2.5 py-1 font-medium text-white hover:bg-slate-600 disabled:opacity-60"
                        >
                          Leave
                        </button>
                      )}
                      {canEndHuddle(h) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleHuddleAction(h.id, "end")}
                          className="flex items-center gap-1 rounded-lg bg-rose-600/90 px-2.5 py-1 font-medium text-white hover:bg-rose-500 disabled:opacity-60"
                        >
                          <PhoneOff className="h-3 w-3" />
                          End
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {huddles.length === 0 && (
                <p className="text-xs text-slate-500">No active calls right now.</p>
              )}
            </div>
          )}
        </div>

        {/* Ephemeral Clips */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Ephemeral Voice Clips ({clips.length})
              </h2>
              {!channelId && targetType === "channel" && targetChannelId && (
                <button
                  type="button"
                  onClick={() => setShowAllClips((v) => !v)}
                  className="rounded-md border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {showAllClips ? "All Visible" : "Channel Only"}
                </button>
              )}
            </div>
            {!isRecording ? (
              <button
                type="button"
                onClick={handleStartRecording}
                disabled={isUploading}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
              >
                {isUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                {isUploading ? "Uploading..." : "Record Voice Clip"}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopRecording}
                className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop & Send ({recordSeconds}s)
              </button>
            )}
          </div>

          {playbackUrl &&
            (playbackMime.startsWith("video/") ? (
              <video
                controls
                autoPlay
                src={playbackUrl}
                onEnded={handlePlaybackEnded}
                onError={() => {
                  setErrorMsg("Unable to play video clip in this browser.");
                  setPlaybackUrl(null);
                }}
                className="w-full rounded-xl"
              />
            ) : (
              <audio
                controls
                autoPlay
                src={playbackUrl}
                onEnded={handlePlaybackEnded}
                onError={() => {
                  setErrorMsg("Unable to play audio clip in this browser.");
                  setPlaybackUrl(null);
                }}
                className="w-full"
              />
            ))}

          <div className="space-y-2">
            {clips.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {c.mimeType} • {c.durationSec}s
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Expires {new Date(c.expiresAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePlayClip(c)}
                    className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 font-medium text-white hover:bg-indigo-500"
                  >
                    <Play className="h-3 w-3" />
                    Play
                  </button>
                  {(currentUserRole === "admin" || c.senderId === currentUserId) && (
                    <button
                      type="button"
                      onClick={() => handleDeleteClip(c.id)}
                      title={
                        currentUserRole === "admin" && c.senderId !== currentUserId
                          ? "Master Delete Clip (Admin)"
                          : "Delete my clip"
                      }
                      className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
            {clips.length === 0 && (
              <p className="text-xs text-slate-500">No active ephemeral clips.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
