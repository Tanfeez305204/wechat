import { Mic, MicOff, PhoneCall, PhoneOff, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../supabase.js";

const servers = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }
  ],
  iceCandidatePoolSize: 10
};

export default function AudioCall({ user, conversationId, onClose }) {
  const [callId, setCallId] = useState("");
  const [status, setStatus] = useState("Ready");
  const [muted, setMuted] = useState(false);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const channelsRef = useRef([]);

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, []);

  const cleanup = async () => {
    channelsRef.current.forEach((channel) => supabase.removeChannel(channel));
    channelsRef.current = [];
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
  };

  const prepareConnection = async () => {
    await cleanup();
    const pc = new RTCPeerConnection(servers);
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    pc.ontrack = (event) => {
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = event.streams[0];
      }
    };
    pcRef.current = pc;
    localStreamRef.current = stream;
    return pc;
  };

  const insertCandidate = (call_id, candidate_type, candidate) => {
    return supabase.from("call_candidates").insert({
      call_id,
      candidate_type,
      candidate
    });
  };

  const startCall = async () => {
    setStatus("Creating call...");
    const pc = await prepareConnection();

    const { data: call, error } = await supabase
      .from("calls")
      .insert({
        conversation_id: conversationId,
        caller_id: user.id,
        caller_email: user.email
      })
      .select("id")
      .single();

    if (error || !call) {
      setStatus(error?.message || "Call create failed");
      return;
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        insertCandidate(call.id, "offer", event.candidate.toJSON());
      }
    };

    const offerDescription = await pc.createOffer();
    await pc.setLocalDescription(offerDescription);
    await supabase
      .from("calls")
      .update({
        offer: {
          type: offerDescription.type,
          sdp: offerDescription.sdp
        }
      })
      .eq("id", call.id);

    setCallId(call.id);
    setStatus("Share this call code");

    const callChannel = supabase
      .channel(`call-${call.id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "calls", filter: `id=eq.${call.id}` },
        ({ new: nextCall }) => {
          if (!pc.currentRemoteDescription && nextCall.answer) {
            pc.setRemoteDescription(new RTCSessionDescription(nextCall.answer));
            setStatus("Connected");
          }
        }
      )
      .subscribe();

    const candidateChannel = supabase
      .channel(`answer-candidates-${call.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "call_candidates", filter: `call_id=eq.${call.id}` },
        ({ new: row }) => {
          if (row.candidate_type === "answer") {
            pc.addIceCandidate(new RTCIceCandidate(row.candidate));
          }
        }
      )
      .subscribe();

    channelsRef.current.push(callChannel, candidateChannel);
  };

  const joinCall = async () => {
    const cleanId = callId.trim();
    if (!cleanId) return;
    setStatus("Joining call...");
    const pc = await prepareConnection();

    const { data: call, error } = await supabase
      .from("calls")
      .select("*")
      .eq("id", cleanId)
      .eq("conversation_id", conversationId)
      .single();

    if (error || !call?.offer) {
      setStatus("Call code not found");
      return;
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        insertCandidate(cleanId, "answer", event.candidate.toJSON());
      }
    };

    await pc.setRemoteDescription(new RTCSessionDescription(call.offer));
    const answerDescription = await pc.createAnswer();
    await pc.setLocalDescription(answerDescription);
    await supabase
      .from("calls")
      .update({
        answer: {
          type: answerDescription.type,
          sdp: answerDescription.sdp
        },
        answered_by_id: user.id,
        answered_by_email: user.email,
        answered_at: new Date().toISOString()
      })
      .eq("id", cleanId);

    const { data: existingCandidates } = await supabase
      .from("call_candidates")
      .select("candidate")
      .eq("call_id", cleanId)
      .eq("candidate_type", "offer");

    existingCandidates?.forEach((row) => {
      pc.addIceCandidate(new RTCIceCandidate(row.candidate));
    });

    setStatus("Connected");

    const candidateChannel = supabase
      .channel(`offer-candidates-${cleanId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "call_candidates", filter: `call_id=eq.${cleanId}` },
        ({ new: row }) => {
          if (row.candidate_type === "offer") {
            pc.addIceCandidate(new RTCIceCandidate(row.candidate));
          }
        }
      )
      .subscribe();

    channelsRef.current.push(candidateChannel);
  };

  const endCall = async () => {
    const cleanId = callId.trim();
    await cleanup();
    if (cleanId) {
      await supabase.from("calls").delete().eq("id", cleanId);
    }
    onClose();
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  };

  return (
    <div className="call-backdrop">
      <section className="call-modal" role="dialog" aria-modal="true" aria-label="Audio call">
        <header>
          <div>
            <h3>Audio Call</h3>
            <span>{status}</span>
          </div>
          <button className="icon-button danger" onClick={endCall} aria-label="Close call" title="Close call">
            <PhoneOff size={20} />
          </button>
        </header>

        <audio ref={remoteAudioRef} autoPlay playsInline />

        <div className="call-code">
          <label htmlFor="call-code">Call code</label>
          <input
            id="call-code"
            value={callId}
            onChange={(event) => setCallId(event.target.value)}
            placeholder="Paste call code"
          />
        </div>

        <div className="call-actions">
          <button onClick={startCall} className="primary-action">
            <PhoneCall size={18} />
            Start
          </button>
          <button onClick={joinCall} className="secondary-action">
            <Volume2 size={18} />
            Join
          </button>
          <button onClick={toggleMute} className="secondary-action">
            {muted ? <MicOff size={18} /> : <Mic size={18} />}
            {muted ? "Unmute" : "Mute"}
          </button>
        </div>
      </section>
    </div>
  );
}
