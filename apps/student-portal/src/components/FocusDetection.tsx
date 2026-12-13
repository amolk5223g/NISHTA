import { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Bell,
  Eye,
  EyeOff,
  RefreshCw,
  UserCheck,
  UserX,
  ScanFace,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import * as tmImage from "@teachablemachine/image";
import { startContinuousAlarm, stopContinuousAlarm, isAlarmPlaying } from "@/utils/beep";

export type VisionPresenceStatus = "focused" | "looking_away" | "moved_from_desk";

declare global {
  interface Window {
    cv: any;
    Module?: any;
    FaceDetection?: new (config?: { locateFile?: (file: string, prefix?: string) => string }) => {
      setOptions: (opts: { selfieMode?: boolean; model?: string; minDetectionConfidence?: number }) => void;
      onResults: (cb: (results: any) => void) => void;
      send: (inputs: { image: HTMLVideoElement | HTMLCanvasElement }) => Promise<void>;
      initialize?: () => Promise<void>;
      close: () => Promise<void>;
    };
  }
}

interface FocusState {
  isFocused: boolean;
  confidence: number;
  status: "loading" | "ready" | "detecting" | "error";
  presenceStatus: VisionPresenceStatus;
  loadingStage?: string;
  error?: string;
  engineLabel?: string;
  predictions?: { className: string; probability: number }[];
}

export interface FocusDistractionEventPayload {
  eventType: "moved_from_desk" | "looking_away";
  reason: string;
  awaySeconds: number;
}

export interface FocusPresenceChangePayload {
  presenceStatus: VisionPresenceStatus;
  faceDetected: boolean;
  eyesDetected: boolean;
  isFocused: boolean;
  confidence: number;
  engine: string;
}

interface FocusDetectionProps {
  onDistractedTooLong?: () => void;
  onDistractionEvent?: (payload: FocusDistractionEventPayload) => void;
  onPresenceChange?: (state: FocusPresenceChangePayload) => void;
  onDisableCamera?: () => void;
  audioAlertsEnabled?: boolean;
  paused?: boolean;
  absentThresholdSeconds?: number;
  lookingAwayThresholdSeconds?: number;
}

const MEDIAPIPE_SCRIPT_URL = "/mediapipe/face_detection/face_detection.js";
const LOCAL_OPENCV_URL = "/opencv.js";

const FocusDetection = ({
  onDistractedTooLong,
  onDistractionEvent,
  onPresenceChange,
  onDisableCamera,
  audioAlertsEnabled = true,
  paused = false,
  absentThresholdSeconds = 6,
  lookingAwayThresholdSeconds = 7,
}: FocusDetectionProps) => {
  const isMountedRef = useRef<boolean>(true);
  const isDetectingRef = useRef<boolean>(false);
  const pausedRef = useRef<boolean>(paused);
  const audioEnabledRef = useRef<boolean>(audioAlertsEnabled);

  const videoRef = useRef<HTMLVideoElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);

  const onDistractedTooLongRef = useRef(onDistractedTooLong);
  const onDistractionEventRef = useRef(onDistractionEvent);
  const onPresenceChangeRef = useRef(onPresenceChange);

  useEffect(() => {
    pausedRef.current = paused;
    if (paused && isAlarmPlaying()) {
      stopContinuousAlarm();
    }
  }, [paused]);

  useEffect(() => {
    audioEnabledRef.current = audioAlertsEnabled;
    if (!audioAlertsEnabled && isAlarmPlaying()) {
      stopContinuousAlarm();
    }
  }, [audioAlertsEnabled]);

  useEffect(() => {
    onDistractedTooLongRef.current = onDistractedTooLong;
  }, [onDistractedTooLong]);

  useEffect(() => {
    onDistractionEventRef.current = onDistractionEvent;
  }, [onDistractionEvent]);

  useEffect(() => {
    onPresenceChangeRef.current = onPresenceChange;
  }, [onPresenceChange]);

  // Vision Engine Refs
  const mpDetectorRef = useRef<any>(null);
  const mpResolveRef = useRef<((results: any) => void) | null>(null);
  const tmModelRef = useRef<tmImage.CustomMobileNet | null>(null);
  const cvReadyRef = useRef<any>(null);
  const faceCascadeRef = useRef<any>(null);
  const eyeCascadeRef = useRef<any>(null);

  // Timing & Alert Throttling Refs
  const lastFrameMsRef = useRef<number>(Date.now());
  const absentSecondsRef = useRef<number>(0);
  const awaySecondsRef = useRef<number>(0);
  const focusedStreakRef = useRef<number>(0);
  const lastAbsentReportMsRef = useRef<number>(0);
  const lastAwayReportMsRef = useRef<number>(0);
  const lastPresenceEmittedRef = useRef<string>("");

  // UI Status
  const [faceDetected, setFaceDetected] = useState<boolean>(false);
  const [eyesDetected, setEyesDetected] = useState<boolean>(false);
  const [awayCounter, setAwayCounter] = useState<number>(0);
  const [alarmActive, setAlarmActive] = useState<boolean>(false);
  const [statusReason, setStatusReason] = useState<string>("Initializing vision models...");

  const [focusState, setFocusState] = useState<FocusState>({
    isFocused: false,
    confidence: 0,
    status: "loading",
    presenceStatus: "focused",
    loadingStage: "Starting camera & AI vision engine...",
    engineLabel: "Loading",
  });

  // Load classic script safely once
  const loadScript = useCallback((src: string, matchPart: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src*="${matchPart}"]`) as HTMLScriptElement | null;
      if (existing) {
        if (existing.getAttribute("data-loaded") === "true") {
          resolve();
          return;
        }
        const onLoad = () => {
          existing.setAttribute("data-loaded", "true");
          resolve();
        };
        const onErr = () => reject(new Error(`Failed to load ${src}`));
        existing.addEventListener("load", onLoad, { once: true });
        existing.addEventListener("error", onErr, { once: true });
        // Timeout fallback if script already loaded before listener attached
        setTimeout(() => resolve(), 1500);
        return;
      }

      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.type = "text/javascript";
      script.onload = () => {
        script.setAttribute("data-loaded", "true");
        resolve();
      };
      script.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.body.appendChild(script);
    });
  }, []);

  // Load MediaPipe FaceDetection locally from /mediapipe/face_detection/
  const initMediaPipeFaceDetector = useCallback(async (): Promise<any> => {
    if (!window.FaceDetection) {
      await loadScript(MEDIAPIPE_SCRIPT_URL, "face_detection.js");
    }

    // Wait briefly for window.FaceDetection global registration
    const waitStart = Date.now();
    while (!window.FaceDetection && Date.now() - waitStart < 4000) {
      await new Promise((r) => setTimeout(r, 100));
    }

    if (!window.FaceDetection) {
      throw new Error("MediaPipe FaceDetection constructor unavailable");
    }

    const detector = new window.FaceDetection({
      locateFile: (file: string) => `/mediapipe/face_detection/${file}`,
    });
    detector.setOptions({
      selfieMode: false,
      model: "short",
      minDetectionConfidence: 0.55,
    });
    detector.onResults((results: any) => {
      if (mpResolveRef.current) {
        const resolver = mpResolveRef.current;
        mpResolveRef.current = null;
        resolver(results);
      }
    });
    if (typeof detector.initialize === "function") {
      await detector.initialize();
    }
    return detector;
  }, [loadScript]);

  // Load local OpenCV.js and wait for Promise / WASM runtime properly
  const initLocalOpenCV = useCallback(async (): Promise<any> => {
    await loadScript(LOCAL_OPENCV_URL, "opencv.js");

    const waitStart = Date.now();
    while (!window.cv && Date.now() - waitStart < 6000) {
      await new Promise((r) => setTimeout(r, 120));
    }
    if (!window.cv) {
      throw new Error("Local /opencv.js did not initialize window.cv");
    }

    let cvObj = window.cv;
    if (typeof cvObj === "function") {
      cvObj = await cvObj();
    } else if (cvObj && typeof cvObj.then === "function") {
      cvObj = await cvObj;
    } else if (!cvObj.Mat) {
      await new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + 7000;
        const prevCb = cvObj.onRuntimeInitialized;
        cvObj.onRuntimeInitialized = () => {
          prevCb?.();
          resolve();
        };
        const poll = setInterval(() => {
          if (cvObj.Mat && cvObj.CascadeClassifier) {
            clearInterval(poll);
            resolve();
          } else if (Date.now() > deadline) {
            clearInterval(poll);
            reject(new Error("OpenCV WASM runtime readiness timeout"));
          }
        }, 150);
      });
    }

    window.cv = cvObj;
    return cvObj;
  }, [loadScript]);

  const loadXmlToOpenCV = async (cv: any, url: string, path: string): Promise<boolean> => {
    if (!cv || !cv.FS_createDataFile) return false;
    try {
      const response = await fetch(url);
      if (!response.ok) return false;
      const buffer = await response.arrayBuffer();
      const data = new Uint8Array(buffer);
      try {
        cv.FS_unlink("/" + path);
      } catch {}
      try {
        cv.FS_unlink(path);
      } catch {}
      cv.FS_createDataFile("/", path, data, true, false, false);
      return true;
    } catch (e) {
      console.warn(`OpenCV XML load warning for ${path}:`, e);
      return false;
    }
  };

  // Draw live face box & eye landmarks overlay onto overlayCanvasRef
  const drawOverlay = (
    detection: any | null,
    opencvRect: { x: number; y: number; width: number; height: number } | null,
    isFocusedState: boolean,
    isMovedAway: boolean
  ) => {
    const canvas = overlayCanvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !video.videoWidth || !video.videoHeight) return;

    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const w = canvas.width;
    const h = canvas.height;
    const strokeColor = isMovedAway ? "#f43f5e" : isFocusedState ? "#10b981" : "#f59e0b";

    if (detection?.boundingBox) {
      const bb = detection.boundingBox;
      const bw = bb.width * w;
      const bh = bb.height * h;
      const bx = bb.xCenter * w - bw / 2;
      const by = bb.yCenter * h - bh / 2;

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 10);
      ctx.stroke();

      // Draw facial landmarks (0=Right Eye, 1=Left Eye, 2=Nose)
      const lm = detection.landmarks || [];
      [0, 1].forEach((idx) => {
        if (lm[idx]) {
          ctx.fillStyle = isFocusedState ? "#34d399" : "#fbbf24";
          ctx.beginPath();
          ctx.arc(lm[idx].x * w, lm[idx].y * h, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(0,0,0,0.6)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      });
      if (lm[2]) {
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.beginPath();
        ctx.arc(lm[2].x * w, lm[2].y * h, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (opencvRect) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(opencvRect.x, opencvRect.y, opencvRect.width, opencvRect.height, 10);
      ctx.stroke();
    }
  };

  // Run one frame through MediaPipe FaceDetection
  const runMediaPipeFrame = async (video: HTMLVideoElement): Promise<any | null> => {
    const detector = mpDetectorRef.current;
    if (!detector) return null;

    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (mpResolveRef.current === handleResult) {
          mpResolveRef.current = null;
          resolve(null);
        }
      }, 1500);

      const handleResult = (results: any) => {
        clearTimeout(timer);
        resolve(results);
      };

      mpResolveRef.current = handleResult;
      detector.send({ image: video }).catch(() => {
        clearTimeout(timer);
        if (mpResolveRef.current === handleResult) {
          mpResolveRef.current = null;
        }
        resolve(null);
      });
    });
  };

  // Main Detection Loop
  const startDetectionLoop = useCallback(() => {
    if (isDetectingRef.current) return;
    isDetectingRef.current = true;
    lastFrameMsRef.current = Date.now();

    const detect = async () => {
      if (!isMountedRef.current || !isDetectingRef.current) return;
      const video = videoRef.current;
      const workCanvas = workCanvasRef.current;

      if (
        !video ||
        !workCanvas ||
        video.readyState < 2 ||
        !video.videoWidth ||
        !video.videoHeight ||
        pausedRef.current
      ) {
        lastFrameMsRef.current = Date.now();
        loopTimerRef.current = setTimeout(() => {
          rafRef.current = requestAnimationFrame(detect);
        }, 400);
        return;
      }

      const now = Date.now();
      const deltaSeconds = Math.min(2.0, Math.max(0.1, (now - lastFrameMsRef.current) / 1000));
      lastFrameMsRef.current = now;

      let src: any = null;
      let gray: any = null;
      let facesVec: any = null;
      let minFaceSize: any = null;
      let maxFaceSize: any = null;

      try {
        let faceVisible = false;
        let eyesVisible = false;
        let gazeCentered = false;
        let modelConfidence = 0;
        let activeEngine = "Camera";
        let topDetection: any = null;
        let opencvFaceRect: { x: number; y: number; width: number; height: number } | null = null;
        let reasonText = "Scanning desk & posture...";

        // -------------------------------------------------------------
        // 1. Primary: MediaPipe FaceDetection (Face Box + 6 Landmarks)
        // -------------------------------------------------------------
        if (mpDetectorRef.current) {
          const mpRes = await runMediaPipeFrame(video);
          activeEngine = "MediaPipe Vision";
          const detections = mpRes?.detections || [];

          if (detections.length > 0) {
            topDetection = detections[0];
            const bb = topDetection.boundingBox;
            const landmarks = topDetection.landmarks || [];
            const rawScore =
              typeof topDetection.V?.[0]?.ga === "number"
                ? topDetection.V[0].ga
                : typeof topDetection.score?.[0] === "number"
                ? topDetection.score[0]
                : 0.9;

            // Ensure face is meaningfully inside the webcam viewport
            const inFrame =
              bb &&
              bb.width >= 0.06 &&
              bb.height >= 0.06 &&
              bb.xCenter >= 0.04 &&
              bb.xCenter <= 0.96 &&
              bb.yCenter >= 0.04 &&
              bb.yCenter <= 0.96;

            if (inFrame) {
              faceVisible = true;
              modelConfidence = Math.min(1, Math.max(0.55, rawScore));

              const rightEye = landmarks[0];
              const leftEye = landmarks[1];
              const nose = landmarks[2];

              if (rightEye && leftEye) {
                const eyeDx = leftEye.x - rightEye.x;
                const eyeDy = leftEye.y - rightEye.y;
                const eyeDist = Math.hypot(eyeDx, eyeDy);
                const eyeMidX = (rightEye.x + leftEye.x) / 2;
                const eyeMidY = (rightEye.y + leftEye.y) / 2;

                const eyesSpreadValid = eyeDist >= 0.025;
                if (eyesSpreadValid && nose) {
                  const yawRatio = Math.abs(nose.x - eyeMidX) / Math.max(eyeDist, 0.001);
                  const pitchRatio = (nose.y - eyeMidY) / Math.max(eyeDist, 0.001);

                  eyesVisible = true;
                  gazeCentered = yawRatio <= 0.62 && pitchRatio >= 0.12 && pitchRatio <= 1.38;

                  if (!gazeCentered) {
                    reasonText =
                      yawRatio > 0.62
                        ? "Head turned away from screen"
                        : "Looking down or away from screen";
                  } else {
                    reasonText = "Face & eyes locked on screen";
                  }
                } else if (eyesSpreadValid) {
                  eyesVisible = true;
                  gazeCentered = true;
                  reasonText = "Face & eyes detected";
                }
              }
            }
          }
        }

        // -------------------------------------------------------------
        // 2. Secondary / Eye Verification: Local OpenCV Haar Cascade
        // -------------------------------------------------------------
        const cv = cvReadyRef.current;
        const wCtx = workCanvas.getContext("2d");
        if (cv && faceCascadeRef.current && wCtx) {
          const targetW = 320;
          const targetH = Math.max(180, Math.round((video.videoHeight / video.videoWidth) * targetW));
          workCanvas.width = targetW;
          workCanvas.height = targetH;
          wCtx.drawImage(video, 0, 0, targetW, targetH);

          src = cv.imread(workCanvas);
          gray = new cv.Mat();
          cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
          cv.equalizeHist(gray, gray);

          facesVec = new cv.RectVector();
          minFaceSize = new cv.Size(36, 36);
          maxFaceSize = new cv.Size(0, 0);
          faceCascadeRef.current.detectMultiScale(gray, facesVec, 1.15, 3, 0, minFaceSize, maxFaceSize);

          if (facesVec.size() > 0) {
            const fRect = facesVec.get(0);
            const scaleX = video.videoWidth / targetW;
            const scaleY = video.videoHeight / targetH;
            opencvFaceRect = {
              x: fRect.x * scaleX,
              y: fRect.y * scaleY,
              width: fRect.width * scaleX,
              height: fRect.height * scaleY,
            };

            if (!mpDetectorRef.current) {
              activeEngine = "OpenCV Haar";
              faceVisible = true;
              modelConfidence = Math.max(modelConfidence, 0.88);
            }

            // Verify eyes inside upper 65% of detected face ROI
            if (eyeCascadeRef.current) {
              let roiMat: any = null;
              let eyesVec: any = null;
              let minEyeSize: any = null;
              let maxEyeSize: any = null;
              try {
                const upperRect = new cv.Rect(
                  fRect.x,
                  fRect.y,
                  fRect.width,
                  Math.max(20, Math.floor(fRect.height * 0.65))
                );
                roiMat = gray.roi(upperRect);
                eyesVec = new cv.RectVector();
                minEyeSize = new cv.Size(12, 12);
                maxEyeSize = new cv.Size(0, 0);
                eyeCascadeRef.current.detectMultiScale(
                  roiMat,
                  eyesVec,
                  1.1,
                  2,
                  0,
                  minEyeSize,
                  maxEyeSize
                );
                if (eyesVec.size() >= 1 && !mpDetectorRef.current) {
                  eyesVisible = true;
                  gazeCentered = true;
                  reasonText = "OpenCV face & eyes detected";
                }
              } finally {
                if (roiMat) roiMat.delete();
                if (eyesVec) eyesVec.delete();
                if (minEyeSize) minEyeSize.delete();
                if (maxEyeSize) maxEyeSize.delete();
              }
            } else if (!mpDetectorRef.current) {
              eyesVisible = true;
              gazeCentered = true;
            }
          }
        }

        // -------------------------------------------------------------
        // 3. Optional Posture Check (Teachable Machine) - NEVER overrides absent face!
        // -------------------------------------------------------------
        let sortedPredictions: { className: string; probability: number }[] = [];
        if (faceVisible && tmModelRef.current) {
          try {
            const tmPreds = await tmModelRef.current.predict(video);
            sortedPredictions = [...tmPreds].sort((a, b) => b.probability - a.probability);
            const top = sortedPredictions[0];
            if (top) {
              const cls = top.className.toLowerCase();
              if ((cls.includes("distracted") || cls.includes("confused")) && top.probability >= 0.8) {
                gazeCentered = false;
                reasonText = `Posture classified as ${top.className} (${Math.round(top.probability * 100)}%)`;
              }
              modelConfidence = Math.round(((modelConfidence + top.probability) / 2) * 100) / 100;
            }
          } catch {
            // Optional TM prediction error ignored
          }
        }

        // If neither MediaPipe nor OpenCV detected a face, NEVER fall back to TM "Focused"!
        if (!mpDetectorRef.current && !faceCascadeRef.current) {
          reasonText = "No vision engine available yet";
        } else if (!faceVisible) {
          eyesVisible = false;
          gazeCentered = false;
          modelConfidence = 0;
          reasonText = "No face visible — student moved away from desk";
        }

        // -------------------------------------------------------------
        // 4. Unified State & Sustained Distraction / Desk-Leave Alerts
        // -------------------------------------------------------------
        const isCurrentlyFocused = faceVisible && eyesVisible && gazeCentered;
        const presenceStatus: VisionPresenceStatus = !faceVisible
          ? "moved_from_desk"
          : !isCurrentlyFocused
          ? "looking_away"
          : "focused";

        if (!faceVisible) {
          absentSecondsRef.current += deltaSeconds;
          awaySecondsRef.current = 0;
          focusedStreakRef.current = 0;

          if (absentSecondsRef.current >= absentThresholdSeconds) {
            if (audioEnabledRef.current && !isAlarmPlaying()) {
              startContinuousAlarm(1200, 350, 350);
              if (isMountedRef.current) setAlarmActive(true);
            }
            if (now - lastAbsentReportMsRef.current >= 22000) {
              lastAbsentReportMsRef.current = now;
              const secs = Math.round(absentSecondsRef.current);
              onDistractionEventRef.current?.({
                eventType: "moved_from_desk",
                reason: `Student moved away from desk (face absent for ${secs}s).`,
                awaySeconds: secs,
              });
              onDistractedTooLongRef.current?.();
            }
          }
        } else if (!isCurrentlyFocused) {
          awaySecondsRef.current += deltaSeconds;
          absentSecondsRef.current = 0;
          focusedStreakRef.current = 0;

          if (awaySecondsRef.current >= lookingAwayThresholdSeconds) {
            if (audioEnabledRef.current && !isAlarmPlaying()) {
              startContinuousAlarm(1050, 320, 420);
              if (isMountedRef.current) setAlarmActive(true);
            }
            if (now - lastAwayReportMsRef.current >= 22000) {
              lastAwayReportMsRef.current = now;
              const secs = Math.round(awaySecondsRef.current);
              onDistractionEventRef.current?.({
                eventType: "looking_away",
                reason: `${reasonText} (${secs}s).`,
                awaySeconds: secs,
              });
              onDistractedTooLongRef.current?.();
            }
          }
        } else {
          absentSecondsRef.current = 0;
          awaySecondsRef.current = 0;
          focusedStreakRef.current += deltaSeconds;

          if (focusedStreakRef.current >= 1.5 && isAlarmPlaying()) {
            stopContinuousAlarm();
            if (isMountedRef.current) setAlarmActive(false);
          }
        }

        drawOverlay(topDetection, opencvFaceRect, isCurrentlyFocused, !faceVisible);

        if (isMountedRef.current) {
          setFaceDetected(faceVisible);
          setEyesDetected(eyesVisible && gazeCentered);
          setAwayCounter(Math.round(Math.max(absentSecondsRef.current, awaySecondsRef.current)));
          setStatusReason(reasonText);
          setFocusState({
            isFocused: isCurrentlyFocused,
            confidence: modelConfidence,
            status: "detecting",
            presenceStatus,
            engineLabel: activeEngine,
            predictions: sortedPredictions,
          });
        }

        if (lastPresenceEmittedRef.current !== presenceStatus) {
          lastPresenceEmittedRef.current = presenceStatus;
          onPresenceChangeRef.current?.({
            presenceStatus,
            faceDetected: faceVisible,
            eyesDetected: eyesVisible && gazeCentered,
            isFocused: isCurrentlyFocused,
            confidence: modelConfidence,
            engine: activeEngine,
          });
        }
      } catch (loopErr) {
        console.warn("Detection loop warning:", loopErr);
      } finally {
        if (src) src.delete();
        if (gray) gray.delete();
        if (facesVec) facesVec.delete();
        if (minFaceSize) minFaceSize.delete();
        if (maxFaceSize) maxFaceSize.delete();
      }

      if (isMountedRef.current && isDetectingRef.current) {
        loopTimerRef.current = setTimeout(() => {
          rafRef.current = requestAnimationFrame(detect);
        }, 500);
      }
    };

    detect();
  }, [absentThresholdSeconds, lookingAwayThresholdSeconds]);

  // Main Initialization Pipeline
  const initPipeline = useCallback(async () => {
    if (!isMountedRef.current) return;

    isDetectingRef.current = false;
    if (loopTimerRef.current) clearTimeout(loopTimerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    absentSecondsRef.current = 0;
    awaySecondsRef.current = 0;
    focusedStreakRef.current = 0;

    setFocusState({
      isFocused: false,
      confidence: 0,
      status: "loading",
      presenceStatus: "focused",
      loadingStage: "Requesting webcam permission...",
    });

    try {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        });
      } catch (constraintErr: any) {
        if (
          constraintErr.name === "NotFoundError" ||
          constraintErr.name === "DevicesNotFoundError" ||
          constraintErr.name === "NotAllowedError" ||
          constraintErr.name === "PermissionDeniedError"
        ) {
          throw constraintErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }

      if (!isMountedRef.current || !stream) {
        if (stream) stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch (playErr) {
          console.warn("Video autoplay notice:", playErr);
        }
      }

      setFocusState((prev) => ({
        ...prev,
        status: "loading",
        loadingStage: "Loading Face & Eye Detection models...",
      }));

      // Load Primary MediaPipe Face & Eye Landmark Detector first (fast & local)
      try {
        mpDetectorRef.current = await initMediaPipeFaceDetector();
      } catch (mpErr) {
        console.warn("MediaPipe init fallback to OpenCV:", mpErr);
      }

      // Load local OpenCV Haar Cascades (async secondary eye verifier / fallback)
      (async () => {
        try {
          const cv = await initLocalOpenCV();
          if (cv && isMountedRef.current) {
            cvReadyRef.current = cv;
            const okFace = await loadXmlToOpenCV(
              cv,
              "/models/haarcascade_frontalface_default.xml",
              "haarcascade_frontalface_default.xml"
            );
            const okEye = await loadXmlToOpenCV(
              cv,
              "/models/haarcascade_eye.xml",
              "haarcascade_eye.xml"
            );
            if (okFace) {
              const fc = new cv.CascadeClassifier();
              if (fc.load("haarcascade_frontalface_default.xml")) {
                faceCascadeRef.current = fc;
              } else {
                fc.delete();
              }
            }
            if (okEye) {
              const ec = new cv.CascadeClassifier();
              if (ec.load("haarcascade_eye.xml")) {
                eyeCascadeRef.current = ec;
              } else {
                ec.delete();
              }
            }
          }
        } catch (cvErr) {
          console.warn("Local OpenCV optional load warning:", cvErr);
        }
      })();

      // Load optional Teachable Machine posture model silently in background
      (async () => {
        try {
          let tmModel: any = null;
          try {
            tmModel = await tmImage.load(
              window.location.origin + "/models/model.json",
              window.location.origin + "/models/metadata.json"
            );
          } catch {
            tmModel = await tmImage.load(
              window.location.origin + "/model/model.json",
              window.location.origin + "/model/metadata.json"
            );
          }
          if (tmModel && isMountedRef.current) {
            tmModelRef.current = tmModel;
          }
        } catch {
          // Optional TM model unavailable
        }
      })();

      if (isMountedRef.current) {
        startDetectionLoop();
      }
    } catch (err: any) {
      console.error("Camera init error:", err);
      if (isMountedRef.current) {
        let msg = err.message || "Failed to initialize camera.";
        if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
          msg =
            "Camera permission was denied. Allow Camera access in your browser address bar and click Retry.";
        } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
          msg =
            "No webcam found or camera shutter is closed. Check your physical webcam switch and click Retry.";
        } else if (err.name === "NotReadableError" || err.name === "TrackStartError") {
          msg = "Camera is busy in another app (Zoom/Meet/Teams). Close it and click Retry.";
        }
        setFocusState({
          isFocused: false,
          confidence: 0,
          status: "error",
          presenceStatus: "moved_from_desk",
          error: msg,
        });
      }
    }
  }, [initMediaPipeFaceDetector, initLocalOpenCV, startDetectionLoop]);

  useEffect(() => {
    isMountedRef.current = true;
    initPipeline();

    return () => {
      isMountedRef.current = false;
      isDetectingRef.current = false;

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (loopTimerRef.current) clearTimeout(loopTimerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      stopContinuousAlarm();

      try {
        mpDetectorRef.current?.close?.();
        mpDetectorRef.current = null;
      } catch {}

      try {
        if (faceCascadeRef.current) {
          faceCascadeRef.current.delete();
          faceCascadeRef.current = null;
        }
        if (eyeCascadeRef.current) {
          eyeCascadeRef.current.delete();
          eyeCascadeRef.current = null;
        }
      } catch {}
    };
  }, [initPipeline]);

  return (
    <div className="space-y-3">
      {/* Hidden scratch canvas for OpenCV */}
      <canvas ref={workCanvasRef} className="hidden" />

      {/* Webcam Video + Mirrored Face/Eye Overlay */}
      <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video shadow-md border border-border/40">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover"
          style={{ transform: "scaleX(-1)" }}
        />
        <canvas
          ref={overlayCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
          style={{ transform: "scaleX(-1)" }}
        />

        {/* Top-left Face & Eyes Status Pill */}
        {focusState.status === "detecting" && (
          <div className="absolute top-2.5 left-2.5 bg-black/75 backdrop-blur-md px-3 py-1 rounded-full flex items-center gap-2 text-[11px] border border-white/15 shadow-sm">
            {focusState.isFocused ? (
              <>
                <Eye className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-emerald-300 font-semibold">Face & Eyes Detected</span>
              </>
            ) : faceDetected ? (
              <>
                <UserCheck className="h-3.5 w-3.5 text-amber-400" />
                <span className="text-amber-300 font-semibold">Looking Away / Eyes Unclear</span>
              </>
            ) : (
              <>
                <UserX className="h-3.5 w-3.5 text-rose-400" />
                <span className="text-rose-300 font-semibold">No Face — Away From Desk</span>
              </>
            )}
          </div>
        )}

        {/* Engine Pill */}
        {focusState.status === "detecting" && focusState.engineLabel && (
          <div className="absolute bottom-2 right-2 bg-black/65 backdrop-blur-sm px-2 py-0.5 rounded text-[10px] text-white/80 font-mono flex items-center gap-1">
            <ScanFace className="h-3 w-3 text-amber-400" />
            {focusState.engineLabel}
          </div>
        )}

        {/* Refocus Alarm Badge */}
        {alarmActive && (
          <div className="absolute top-2.5 right-2.5 bg-rose-600 text-white px-2.5 py-1 rounded-lg flex items-center gap-1.5 animate-pulse shadow-lg text-[11px] font-bold">
            <Bell className="h-3.5 w-3.5 animate-bounce" />
            <span>{faceDetected ? "LOOK AT SCREEN!" : "RETURN TO DESK!"}</span>
          </div>
        )}

        {/* Loading Spinner Overlay */}
        {focusState.status === "loading" && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="text-center space-y-2.5 max-w-xs">
              <Loader2 className="h-8 w-8 mx-auto text-amber-400 animate-spin" />
              <p className="text-sm font-semibold text-white">Initializing Face & Eye AI</p>
              <p className="text-xs text-slate-300 animate-pulse">
                {focusState.loadingStage || "Loading detection pipeline..."}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Camera / Model Error Recovery */}
      {focusState.status === "error" && (
        <Alert variant="destructive" className="bg-destructive/10 border-destructive/30">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle className="text-sm font-semibold">Camera / Vision Issue</AlertTitle>
          <AlertDescription className="text-xs mt-1 flex flex-col gap-2">
            <span>{focusState.error}</span>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={initPipeline}
                className="gap-1.5 text-xs h-7 border-destructive/40 hover:bg-destructive/20"
              >
                <RefreshCw className="w-3 h-3" />
                Retry Camera & AI
              </Button>
              {onDisableCamera && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onDisableCamera}
                  className="gap-1.5 text-xs h-7 text-foreground"
                >
                  <EyeOff className="w-3 h-3" />
                  Continue Without Camera
                </Button>
              )}
            </div>
          </AlertDescription>
        </Alert>
      )}

      {/* Honest Synchronized Telemetry Card */}
      {focusState.status === "detecting" && (
        <div className="p-3 rounded-xl border border-stone-200 bg-white space-y-2.5 shadow-sm">
          {alarmActive && (
            <div className="bg-rose-50 border border-rose-200 rounded-lg p-2.5 flex items-start gap-2.5">
              <Bell className="h-4 w-4 text-rose-600 mt-0.5 animate-bounce flex-shrink-0" />
              <div className="text-xs">
                <p className="text-rose-700 font-bold">
                  {faceDetected ? "Distraction Alert — Teacher Notified" : "Desk Absence Alert — Teacher Notified"}
                </p>
                <p className="text-rose-600/80 mt-0.5">
                  Return your gaze to the Focus Class screen for 2 seconds to clear the alert.
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {focusState.isFocused ? (
                <>
                  <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 shrink-0">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold text-xs text-emerald-700 block">
                      Deep Focus Verified
                    </span>
                    <p className="text-[11px] text-slate-500 truncate">{statusReason}</p>
                  </div>
                </>
              ) : !faceDetected ? (
                <>
                  <div className="p-1.5 rounded-lg bg-rose-50 text-rose-600 shrink-0">
                    <UserX className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold text-xs text-rose-700 block">
                      Moved Away From Desk ({awayCounter}s)
                    </span>
                    <p className="text-[11px] text-slate-500 truncate">{statusReason}</p>
                  </div>
                </>
              ) : (
                <>
                  <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600 shrink-0">
                    <AlertCircle className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold text-xs text-amber-700 block">
                      Looking Away ({awayCounter}s)
                    </span>
                    <p className="text-[11px] text-slate-500 truncate">{statusReason}</p>
                  </div>
                </>
              )}
            </div>

            <div className="text-right shrink-0">
              <span className="text-base font-bold font-mono text-slate-900">
                {Math.round(focusState.confidence * 100)}%
              </span>
              <p className="text-[10px] text-slate-400">Confidence</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FocusDetection;
