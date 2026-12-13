import { useState, useRef, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { mediaApi } from "@satark/shared-api";

export type CameraStatusType = "enabled" | "disabled" | "unavailable";

interface UseWebRTCStreamOptions {
  role: "teacher" | "student";
  sendMessage: (msg: any) => void;
  lastMessage?: any;
  examId?: string;
  teacherId?: string;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

export function useWebRTCStream({
  role,
  sendMessage,
  lastMessage,
  examId,
  teacherId,
}: UseWebRTCStreamOptions) {
  const [incomingRequest, setIncomingRequest] = useState<{
    teacher_id: string;
    exam_id?: string;
    request_type?: "screen" | "camera";
  } | null>(null);

  const [isSharing, setIsSharing] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<CameraStatusType>("disabled");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [cameraPreviewStream, setCameraPreviewStream] = useState<MediaStream | null>(null);

  const [isViewing, setIsViewing] = useState(false);
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const localCameraStreamRef = useRef<MediaStream | null>(null);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  const examIdRef = useRef<string | undefined>(examId);
  const teacherIdRef = useRef<string | undefined>(teacherId);
  const activePeerIdRef = useRef<string | null>(null);
  const isSharingRef = useRef(false);
  const isCameraActiveRef = useRef(false);
  const cameraStatusRef = useRef<CameraStatusType>("disabled");
  const sendMessageRef = useRef(sendMessage);
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const iceServersExamIdRef = useRef<string | null>(null);

  const getIceServers = useCallback(async (targetExamId?: string): Promise<RTCIceServer[]> => {
    const resolvedExamId = targetExamId || examIdRef.current;
    if (!resolvedExamId) return iceServersRef.current;
    if (iceServersExamIdRef.current === resolvedExamId) {
      return iceServersRef.current;
    }
    try {
      const tokenResp = await mediaApi.getToken(resolvedExamId);
      if (tokenResp?.ice_servers?.length) {
        iceServersRef.current = tokenResp.ice_servers as RTCIceServer[];
        iceServersExamIdRef.current = resolvedExamId;
      }
    } catch {
      // Fallback to default public STUN servers if token endpoint is unavailable
    }
    return iceServersRef.current;
  }, []);

  useEffect(() => {
    examIdRef.current = examId;
  }, [examId]);

  useEffect(() => {
    if (teacherId) teacherIdRef.current = teacherId;
  }, [teacherId]);

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const syncServerState = useCallback(
    async (overrides?: {
      is_sharing?: boolean;
      is_camera?: boolean;
      is_camera_streaming?: boolean;
      camera_status?: CameraStatusType;
    }) => {
      if (role !== "student" || !examIdRef.current) return;
      const sharing = overrides?.is_sharing ?? isSharingRef.current;
      const cam = overrides?.is_camera ?? isCameraActiveRef.current;
      const camStatus =
        overrides?.camera_status ??
        (cam ? "enabled" : cameraStatusRef.current === "unavailable" ? "unavailable" : "disabled");

      try {
        await mediaApi.updateStreamState(examIdRef.current, {
          is_sharing: sharing,
          is_camera: cam,
          is_camera_streaming: overrides?.is_camera_streaming ?? cam,
          camera_status: camStatus,
          connection_status: "connected",
        });
      } catch {
        // Best-effort telemetry sync
      }
    },
    [role]
  );

  const closePeerConnectionOnly = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    pendingIceCandidatesRef.current = [];
  }, []);

  const renegotiateStudentTracks = useCallback(
    async (overrideTeacherId?: string, overrideExamId?: string) => {
      if (role !== "student") return;
      const targetTeacher =
        overrideTeacherId || activePeerIdRef.current || teacherIdRef.current;
      const targetExam = overrideExamId || examIdRef.current;
      if (!targetTeacher) return;

      const screenStream = localScreenStreamRef.current;
      const camStream = localCameraStreamRef.current;
      const screenTrack = screenStream?.getVideoTracks().find((t) => t.readyState === "live") || null;
      const camTrack = camStream?.getVideoTracks().find((t) => t.readyState === "live") || null;

      closePeerConnectionOnly();

      if (!screenTrack && !camTrack) {
        activePeerIdRef.current = null;
        setActivePeerId(null);
        return;
      }

      const iceServers = await getIceServers(targetExam);
      const pc = new RTCPeerConnection({ iceServers });
      let iceRestartAttempted = false;
      pcRef.current = pc;
      activePeerIdRef.current = targetTeacher;
      setActivePeerId(targetTeacher);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendMessageRef.current({
            type: "ice_candidate",
            target_user_id: targetTeacher,
            candidate: event.candidate,
            exam_id: targetExam,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" && !iceRestartAttempted) {
          iceRestartAttempted = true;
          try {
            pc.restartIce?.();
            return;
          } catch {
            // Fall through to mark stopped
          }
        }
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          setIsViewing(false);
        }
      };

      if (screenTrack && screenStream) {
        try {
          if ("contentHint" in screenTrack) screenTrack.contentHint = "detail";
        } catch {
          // ignore unsupported contentHint
        }
        pc.addTrack(screenTrack, screenStream);
      }

      if (camTrack && camStream) {
        try {
          if ("contentHint" in camTrack) camTrack.contentHint = "motion";
        } catch {
          // ignore unsupported contentHint
        }
        pc.addTrack(camTrack, camStream);
      }

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const streamType =
        screenTrack && camTrack ? "both" : screenTrack ? "screen" : "camera";

      sendMessageRef.current({
        type: "webrtc_offer",
        target_user_id: targetTeacher,
        sdp: offer,
        exam_id: targetExam,
        stream_type: streamType,
        screen_track_id: screenTrack?.id,
        screen_stream_id: screenStream?.id,
        camera_track_id: camTrack?.id,
        camera_stream_id: camStream?.id,
      });
    },
    [role, closePeerConnectionOnly, getIceServers]
  );

  // Full cleanup of PeerConnection AND all local camera/screen tracks
  const cleanup = useCallback(() => {
    const hadScreen = isSharingRef.current;
    const hadCam = isCameraActiveRef.current;
    const prevTeacher = activePeerIdRef.current || teacherIdRef.current;
    const prevExam = examIdRef.current;

    if (localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      localScreenStreamRef.current = null;
    }
    if (localCameraStreamRef.current) {
      localCameraStreamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      localCameraStreamRef.current = null;
    }

    closePeerConnectionOnly();

    isSharingRef.current = false;
    isCameraActiveRef.current = false;
    cameraStatusRef.current = "disabled";

    setIsSharing(false);
    setIsCameraActive(false);
    setCameraStatus("disabled");
    setCameraPreviewStream(null);
    setIsViewing(false);
    activePeerIdRef.current = null;
    setActivePeerId(null);
    setRemoteStream(null);
    setIncomingRequest(null);

    if (role === "student") {
      if (prevTeacher && (hadScreen || hadCam)) {
        if (hadScreen) {
          sendMessageRef.current({
            type: "screen_share_stopped",
            target_user_id: prevTeacher,
            exam_id: prevExam,
            stream_type: "screen",
          });
        }
        if (hadCam) {
          sendMessageRef.current({
            type: "camera_stream_stopped",
            target_user_id: prevTeacher,
            exam_id: prevExam,
            stream_type: "camera",
          });
        }
      }
      if (prevExam) {
        mediaApi
          .updateStreamState(prevExam, {
            is_sharing: false,
            is_camera: false,
            is_camera_streaming: false,
            camera_status: "disabled",
            connection_status: "disconnected",
          })
          .catch(() => {});
      }
    }
  }, [closePeerConnectionOnly, role]);

  // Stop only screen share while keeping webcam alive if enabled
  const stopScreenShare = useCallback(
    async (targetUserId?: string, overrideExamId?: string) => {
      const target = targetUserId || activePeerIdRef.current || teacherIdRef.current;
      const exId = overrideExamId || examIdRef.current;

      if (localScreenStreamRef.current) {
        localScreenStreamRef.current.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
        localScreenStreamRef.current = null;
      }

      isSharingRef.current = false;
      setIsSharing(false);

      if (role === "student") {
        if (target) {
          sendMessageRef.current({
            type: "screen_share_stopped",
            target_user_id: target,
            exam_id: exId,
            stream_type: "screen",
          });
        }
        await syncServerState({ is_sharing: false });
        if (isCameraActiveRef.current && target) {
          await renegotiateStudentTracks(target, exId);
        } else {
          closePeerConnectionOnly();
        }
      } else {
        cleanup();
      }
    },
    [role, syncServerState, renegotiateStudentTracks, closePeerConnectionOnly, cleanup]
  );

  // Stop only webcam while keeping screen share alive if active
  const stopCameraShare = useCallback(
    async (targetUserId?: string, overrideExamId?: string) => {
      const target = targetUserId || activePeerIdRef.current || teacherIdRef.current;
      const exId = overrideExamId || examIdRef.current;

      if (localCameraStreamRef.current) {
        localCameraStreamRef.current.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
        localCameraStreamRef.current = null;
      }

      isCameraActiveRef.current = false;
      cameraStatusRef.current = "disabled";
      setIsCameraActive(false);
      setCameraStatus("disabled");
      setCameraPreviewStream(null);

      if (role === "student") {
        if (target) {
          sendMessageRef.current({
            type: "camera_stream_stopped",
            target_user_id: target,
            exam_id: exId,
            stream_type: "camera",
          });
        }
        await syncServerState({
          is_camera: false,
          is_camera_streaming: false,
          camera_status: "disabled",
        });
        if (isSharingRef.current && target) {
          await renegotiateStudentTracks(target, exId);
        } else {
          closePeerConnectionOnly();
        }
      }
    },
    [role, syncServerState, renegotiateStudentTracks, closePeerConnectionOnly]
  );

  // Start student webcam stream cleanly & never block exam if camera unavailable/denied
  const startCameraStream = useCallback(
    async (
      overrideTeacherId?: string,
      overrideExamId?: string
    ): Promise<{ ok: boolean; status: CameraStatusType; error?: string }> => {
      const targetTeacher = overrideTeacherId || teacherIdRef.current;
      const targetExam = overrideExamId || examIdRef.current;

      if (targetTeacher) teacherIdRef.current = targetTeacher;
      if (targetExam) examIdRef.current = targetExam;

      const existingLive = localCameraStreamRef.current
        ?.getVideoTracks()
        .some((t) => t.readyState === "live");

      if (existingLive && localCameraStreamRef.current) {
        isCameraActiveRef.current = true;
        cameraStatusRef.current = "enabled";
        setIsCameraActive(true);
        setCameraStatus("enabled");
        setCameraError(null);
        setCameraPreviewStream(localCameraStreamRef.current);
        await syncServerState({
          is_camera: true,
          is_camera_streaming: true,
          camera_status: "enabled",
        });
        await renegotiateStudentTracks(targetTeacher, targetExam);
        return { ok: true, status: "enabled" };
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        const msg = "Camera API is unavailable in this browser context. Continuing without webcam.";
        isCameraActiveRef.current = false;
        cameraStatusRef.current = "unavailable";
        setIsCameraActive(false);
        setCameraStatus("unavailable");
        setCameraError(msg);
        await syncServerState({
          is_camera: false,
          is_camera_streaming: false,
          camera_status: "unavailable",
        });
        return { ok: false, status: "unavailable", error: msg };
      }

      try {
        // Low-overhead resolution/framerate keeps code editor responsive
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 320, max: 640 },
            height: { ideal: 240, max: 480 },
            frameRate: { ideal: 15, max: 15 },
            facingMode: "user",
          },
          audio: false,
        });

        localCameraStreamRef.current = stream;
        isCameraActiveRef.current = true;
        cameraStatusRef.current = "enabled";
        setIsCameraActive(true);
        setCameraStatus("enabled");
        setCameraError(null);
        setCameraPreviewStream(stream);

        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            stopCameraShare();
          };
        }

        if (targetTeacher) {
          sendMessageRef.current({
            type: "camera_stream_started",
            teacher_id: targetTeacher,
            exam_id: targetExam,
          });
        }

        await syncServerState({
          is_camera: true,
          is_camera_streaming: true,
          camera_status: "enabled",
        });
        await renegotiateStudentTracks(targetTeacher, targetExam);
        return { ok: true, status: "enabled" };
      } catch (err: any) {
        const errName = err?.name || "";
        const msg =
          errName === "NotAllowedError" || errName === "PermissionDeniedError"
            ? "Webcam permission denied. You may continue without camera."
            : errName === "NotFoundError" || errName === "DevicesNotFoundError"
            ? "No webcam hardware detected on this device. Continuing without camera."
            : errName === "NotReadableError" || errName === "TrackStartError"
            ? "Webcam is in use by another application. Continuing without camera."
            : err?.message || "Webcam could not be initialized.";

        isCameraActiveRef.current = false;
        cameraStatusRef.current = "unavailable";
        setIsCameraActive(false);
        setCameraStatus("unavailable");
        setCameraError(msg);
        setCameraPreviewStream(null);

        await syncServerState({
          is_camera: false,
          is_camera_streaming: false,
          camera_status: "unavailable",
        });
        return { ok: false, status: "unavailable", error: msg };
      }
    },
    [syncServerState, renegotiateStudentTracks, stopCameraShare]
  );

  // Start student screen share & immediately stream to teacher over WebRTC
  const startScreenShare = useCallback(
    async (overrideTeacherId?: string, overrideExamId?: string) => {
      const targetTeacher = overrideTeacherId || teacherIdRef.current;
      const targetExam = overrideExamId || examIdRef.current;

      if (targetTeacher) teacherIdRef.current = targetTeacher;
      if (targetExam) examIdRef.current = targetExam;

      const existingLive = localScreenStreamRef.current
        ?.getVideoTracks()
        .some((t) => t.readyState === "live");

      if (existingLive && localScreenStreamRef.current) {
        isSharingRef.current = true;
        setIsSharing(true);
        setScreenError(null);
        await syncServerState({ is_sharing: true });
        await renegotiateStudentTracks(targetTeacher, targetExam);
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        const msg = "Screen sharing is not supported in this browser context.";
        setScreenError(msg);
        throw new Error(msg);
      }

      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: "monitor", frameRate: { ideal: 15, max: 20 } },
          audio: false,
        });

        localScreenStreamRef.current = stream;
        isSharingRef.current = true;
        setIsSharing(true);
        setScreenError(null);

        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            stopScreenShare(targetTeacher, targetExam);
          };
        }

        if (targetTeacher) {
          sendMessageRef.current({
            type: "screen_share_accepted",
            teacher_id: targetTeacher,
            exam_id: targetExam,
          });
        }

        await syncServerState({ is_sharing: true });
        await renegotiateStudentTracks(targetTeacher, targetExam);
      } catch (err: any) {
        const msg =
          err?.name === "NotAllowedError"
            ? "Screen share permission was declined."
            : err?.message || "Could not start screen sharing.";
        setScreenError(msg);
        throw new Error(msg);
      }
    },
    [syncServerState, renegotiateStudentTracks, stopScreenShare]
  );

  // Legacy teacher single-stream peer connection helper
  const createTeacherPeerConnection = useCallback(
    async (targetUserId: string, currentExamId?: string) => {
      closePeerConnectionOnly();
      const iceServers = await getIceServers(currentExamId);
      const pc = new RTCPeerConnection({ iceServers });
      let iceRestartAttempted = false;
      pcRef.current = pc;
      activePeerIdRef.current = targetUserId;
      setActivePeerId(targetUserId);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendMessageRef.current({
            type: "ice_candidate",
            target_user_id: targetUserId,
            candidate: event.candidate,
            exam_id: currentExamId,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" && !iceRestartAttempted) {
          iceRestartAttempted = true;
          try {
            pc.restartIce?.();
            return;
          } catch {
            // fall through
          }
        }
        if (
          pc.connectionState === "disconnected" ||
          pc.connectionState === "failed" ||
          pc.connectionState === "closed"
        ) {
          setIsViewing(false);
          setRemoteStream(null);
        }
      };

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          setRemoteStream(event.streams[0]);
          setIsViewing(true);
        }
      };

      return pc;
    },
    [closePeerConnectionOnly, getIceServers]
  );

  const acceptScreenShare = useCallback(async () => {
    if (!incomingRequest) return;
    const { teacher_id, exam_id, request_type } = incomingRequest;
    setIncomingRequest(null);

    if (request_type === "camera") {
      const res = await startCameraStream(teacher_id, exam_id);
      if (res.ok) {
        toast.success("Live webcam streaming active.");
      } else if (res.error) {
        toast.warning(res.error);
      }
      return;
    }

    try {
      await startScreenShare(teacher_id, exam_id);
      if (exam_id) {
        mediaApi.shareResponse(exam_id, true).catch(() => {});
      }
      toast.success("Screen sharing active. Proctor can now view your display.");
    } catch (err: any) {
      if (exam_id) {
        mediaApi.shareResponse(exam_id, false).catch(() => {});
      }
      sendMessageRef.current({
        type: "screen_share_rejected",
        teacher_id,
        exam_id,
      });
      toast.error(err?.message || "Could not start screen sharing.");
    }
  }, [incomingRequest, startCameraStream, startScreenShare]);

  const rejectScreenShare = useCallback(() => {
    if (incomingRequest) {
      if (incomingRequest.exam_id) {
        mediaApi.shareResponse(incomingRequest.exam_id, false).catch(() => {});
      }
      sendMessageRef.current({
        type: "screen_share_rejected",
        teacher_id: incomingRequest.teacher_id,
        exam_id: incomingRequest.exam_id,
      });
      setIncomingRequest(null);
      toast.info("Stream request declined.");
    }
  }, [incomingRequest]);

  // Teacher Actions (for TeacherExamDetail quick view)
  const requestScreenShare = useCallback(
    (studentId: string, currentExamId?: string) => {
      setActivePeerId(studentId);
      sendMessageRef.current({
        type: "screen_share_request",
        student_id: studentId,
        exam_id: currentExamId,
      });
      toast.info("Sent screen share request to student. Awaiting authorization...");
    },
    []
  );

  // WebSocket Signaling Message Dispatcher
  useEffect(() => {
    if (!lastMessage || !lastMessage.type) return;

    const handleSignaling = async () => {
      const msg = lastMessage;
      if (msg.exam_id && examIdRef.current && msg.exam_id !== examIdRef.current) return;

      if (role === "student") {
        if (msg.type === "screen_share_request" || msg.type === "camera_stream_request") {
          if (msg.teacher_id) teacherIdRef.current = msg.teacher_id;
          setIncomingRequest({
            teacher_id: msg.teacher_id,
            exam_id: msg.exam_id,
            request_type: msg.type === "camera_stream_request" ? "camera" : "screen",
          });
        } else if (msg.type === "webrtc_answer" && pcRef.current) {
          try {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const queued = pendingIceCandidatesRef.current;
            pendingIceCandidatesRef.current = [];
            for (const cand of queued) {
              try {
                await pcRef.current.addIceCandidate(new RTCIceCandidate(cand));
              } catch {
                // ignore candidate timing
              }
            }
          } catch (e) {
            console.error("Error setting remote answer:", e);
          }
        } else if (msg.type === "ice_candidate" && msg.candidate) {
          const pc = pcRef.current;
          if (pc && pc.remoteDescription && pc.remoteDescription.type) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } catch {
              // ignore stale candidate
            }
          } else {
            pendingIceCandidatesRef.current.push(msg.candidate);
          }
        } else if (msg.type === "screen_share_stopped") {
          if (msg.stream_type === "screen") {
            await stopScreenShare(msg.teacher_id, msg.exam_id);
          } else {
            cleanup();
            await syncServerState({ is_sharing: false, is_camera: false, is_camera_streaming: false, camera_status: "disabled" });
          }
          toast.info("Proctor ended screen sharing.");
        } else if (msg.type === "camera_stream_stopped") {
          await stopCameraShare(msg.teacher_id, msg.exam_id);
          toast.info("Proctor stopped camera stream.");
        } else if (msg.type === "exam_state_changed" && (msg.status === "ended" || msg.status === "concluded")) {
          cleanup();
        }
      } else if (role === "teacher") {
        if (msg.type === "screen_share_rejected") {
          cleanup();
          toast.warning("Candidate declined the screen share request.");
        } else if (msg.type === "screen_share_accepted") {
          toast.info("Candidate accepted. Negotiating WebRTC stream...");
        } else if (msg.type === "webrtc_offer") {
          try {
            const studentId = msg.student_id || msg.sender_id;
            const pc = await createTeacherPeerConnection(studentId, msg.exam_id);
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendMessageRef.current({
              type: "webrtc_answer",
              target_user_id: studentId,
              sdp: answer,
              exam_id: msg.exam_id,
            });
          } catch (e) {
            console.error("Error responding to offer:", e);
            toast.error("Failed to establish video connection with student.");
          }
        } else if (msg.type === "ice_candidate" && pcRef.current && msg.candidate) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch {
            // ignore stale candidate
          }
        } else if (msg.type === "screen_share_stopped") {
          cleanup();
          toast.info("Candidate stopped screen sharing.");
        }
      }
    };

    handleSignaling();
  }, [lastMessage, role, createTeacherPeerConnection, cleanup, stopScreenShare, stopCameraShare, syncServerState]);

  // Release hardware webcam + screen tracks on unmount
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  return {
    incomingRequest,
    isSharing,
    isViewing,
    remoteStream,
    activePeerId,
    isCameraActive,
    cameraStatus,
    cameraError,
    screenError,
    cameraPreviewStream,
    isMobile: false,
    startScreenShare,
    startCameraStream,
    stopCameraShare,
    acceptScreenShare,
    rejectScreenShare,
    stopScreenShare,
    requestScreenShare,
    cleanupStreams: cleanup,
  };
}
