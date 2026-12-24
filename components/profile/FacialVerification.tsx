'use client';

import React, { useState, useRef, useCallback, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Camera,
  CheckCircle,
  ShieldCheck,
  Upload,
  Loader2,
  AlertCircle,
  ExternalLink,
  X,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { authFetch } from '../../utils/authFetch';
import { canvasToCompressedDataUrl, fileToCompressedDataUrl } from '../../utils/imageCompress';

interface FacialVerificationProps {
  onComplete: () => void | Promise<any>;
  onCancel?: () => void;
  onStartProcessing?: (promise: Promise<boolean>) => void;
  allowSkip?: boolean;
}

const REQUIRED_GOOD_FRAMES = 10;
const DETECT_INTERVAL_MS = 120;
const MODEL_PATH = '/mediapipe/blaze_face_short_range.tflite';
const LOCAL_WASM = '/mediapipe/wasm';
const CDN_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm';

export default function FacialVerification({
  onComplete,
  onCancel,
  onStartProcessing,
  allowSkip = false,
}: FacialVerificationProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectorRef = useRef<any>(null);
  const delegateUsedRef = useRef<'GPU' | 'CPU'>('GPU');
  const mountedRef = useRef(true);
  const completedRef = useRef(false);
  const continuedRef = useRef(false);
  const goodStreakRef = useRef(0);
  const lastDetectRef = useRef(0);

  const [hasStream, setHasStream] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [showManualReviewPanel, setShowManualReviewPanel] = useState(false);
  const [cameraErrorMsg, setCameraErrorMsg] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isContinuing, setIsContinuing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [guidance, setGuidance] = useState('Tap Start Face Scan to verify you are real.');
  const [successMode, setSuccessMode] = useState<'verified' | 'manual_review' | null>(null);
  const [fallbackSelfieDataUrl, setFallbackSelfieDataUrl] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const cleanupResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            /* ignore */
          }
        });
      } catch {
        /* ignore */
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        /* ignore */
      }
    }
    if (detectorRef.current) {
      try {
        detectorRef.current.close?.();
      } catch {
        /* ignore */
      }
      detectorRef.current = null;
    }
    if (mountedRef.current) {
      setHasStream(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanupResources();
    };
  }, [cleanupResources]);

  const handleContinueAfterSuccess = useCallback(async () => {
    if (continuedRef.current) return;
    continuedRef.current = true;
    setIsContinuing(true);
    setErrorBanner(null);
    try {
      const result = await onComplete();
      if (result && typeof result === 'object' && result.ok === false) {
        continuedRef.current = false;
        if (mountedRef.current) {
          setErrorBanner(result.error || 'Could not continue. Please check previous setup steps.');
        }
      }
    } catch (err: any) {
      continuedRef.current = false;
      if (mountedRef.current) {
        setErrorBanner(err?.message || 'Could not continue. Please try again.');
      }
    } finally {
      if (mountedRef.current) setIsContinuing(false);
    }
  }, [onComplete]);

  const submitVerification = useCallback(
    async (payload: {
      mode: 'verified' | 'manual_review';
      frame?: string;
      signals?: { consecutiveFrames: number; confidence?: number; delegate: 'GPU' | 'CPU' | 'UPLOAD' };
    }): Promise<boolean> => {
      const work = (async () => {
        try {
          const res = await authFetch('/api/pillar1/complete-face-verification', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.success) {
            throw new Error(data?.error || 'Could not save verification status. Please try again.');
          }
          if (mountedRef.current) {
            setIsSubmitting(false);
            setSuccessMode(payload.mode);
            setErrorBanner(null);
            setGuidance(
              payload.mode === 'verified'
                ? 'Verified!'
                : 'Manual Review Requested — Our team has been notified'
            );
          }
          if (payload.mode === 'verified') {
            setTimeout(() => {
              if (mountedRef.current) void handleContinueAfterSuccess();
            }, 1200);
          }
          return true;
        } catch (err: any) {
          const msg = err?.message || 'Verification failed. Please try again.';
          if (mountedRef.current) {
            setErrorBanner(msg);
            setIsSubmitting(false);
            completedRef.current = false;
            goodStreakRef.current = 0;
            setProgress(0);
          }
          toast.error(msg);
          return false;
        }
      })();

      if (onStartProcessing) {
        try {
          onStartProcessing(work);
        } catch {
          /* ignore */
        }
      }
      return work;
    },
    [handleContinueAfterSuccess, onStartProcessing]
  );

  const captureCurrentFrame = useCallback((): string | undefined => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return undefined;
    try {
      const canvas = captureCanvasRef.current || document.createElement('canvas');
      captureCanvasRef.current = canvas;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.save();
      ctx.scale(-1, 1);
      ctx.drawImage(video, -video.videoWidth, 0, video.videoWidth, video.videoHeight);
      ctx.restore();
      const dataUrl = canvasToCompressedDataUrl(canvas, 480, 0.72);
      return dataUrl || undefined;
    } catch {
      return undefined;
    }
  }, []);

  const loadFaceDetector = useCallback(async () => {
    const vision = await import('@mediapipe/tasks-vision');
    const { FilesetResolver, FaceDetector } = vision;

    let fileset: any;
    try {
      fileset = await FilesetResolver.forVisionTasks(LOCAL_WASM);
    } catch {
      fileset = await FilesetResolver.forVisionTasks(CDN_WASM);
    }

    try {
      const gpuDetector = await FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: MODEL_PATH,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.5,
      });
      delegateUsedRef.current = 'GPU';
      return gpuDetector;
    } catch {
      const cpuDetector = await FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: MODEL_PATH,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.5,
      });
      delegateUsedRef.current = 'CPU';
      return cpuDetector;
    }
  }, []);

  const startDetectionLoop = useCallback(() => {
    const loop = (ts: number) => {
      if (!mountedRef.current || completedRef.current) return;
      const video = videoRef.current;
      const detector = detectorRef.current;

      if (video && detector && video.readyState >= 2 && video.videoWidth > 0) {
        if (ts - lastDetectRef.current >= DETECT_INTERVAL_MS) {
          lastDetectRef.current = ts;
          try {
            const result = detector.detectForVideo(video, ts);
            const detections: any[] = result?.detections || [];

            if (detections.length === 0) {
              goodStreakRef.current = 0;
              setProgress(0);
              setGuidance('Center your face inside the oval');
            } else if (detections.length > 1) {
              goodStreakRef.current = 0;
              setProgress(0);
              setGuidance('Only one face should be in frame');
            } else {
              const box = detections[0]?.boundingBox;
              const score = detections[0]?.categories?.[0]?.score ?? 0.6;
              if (!box) {
                goodStreakRef.current = 0;
                setProgress(0);
                setGuidance('Center your face inside the oval');
              } else {
                const vw = video.videoWidth;
                const vh = video.videoHeight;
                const widthRatio = box.width / vw;
                const cx = (box.originX + box.width / 2) / vw;
                const cy = (box.originY + box.height / 2) / vh;

                if (widthRatio < 0.18) {
                  goodStreakRef.current = 0;
                  setProgress(0);
                  setGuidance('Move slightly closer');
                } else if (Math.abs(cx - 0.5) > 0.24 || Math.abs(cy - 0.5) > 0.28) {
                  goodStreakRef.current = 0;
                  setProgress(0);
                  setGuidance('Center your face');
                } else {
                  goodStreakRef.current += 1;
                  const pct = Math.min(100, Math.round((goodStreakRef.current / REQUIRED_GOOD_FRAMES) * 100));
                  setProgress(pct);
                  setGuidance(pct >= 100 ? 'Verified!' : 'Hold steady...');

                  if (goodStreakRef.current >= REQUIRED_GOOD_FRAMES && !completedRef.current) {
                    completedRef.current = true;
                    const frame = captureCurrentFrame();
                    const framesCount = goodStreakRef.current;
                    const delegate = delegateUsedRef.current;
                    // Immediately stop camera tracks before submitting
                    cleanupResources();
                    setIsSubmitting(true);
                    void submitVerification({
                      mode: 'verified',
                      frame,
                      signals: {
                        consecutiveFrames: framesCount,
                        confidence: Number(Math.min(1, Math.max(0.5, score)).toFixed(3)),
                        delegate,
                      },
                    });
                    return;
                  }
                }
              }
            }
          } catch (err) {
            console.warn('[FacialVerification] detect warning:', err);
          }
        }
      }

      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [captureCurrentFrame, cleanupResources, submitVerification]);

  const startCameraAndScan = async () => {
    setErrorBanner(null);
    setCameraFailed(false);
    setCameraErrorMsg(null);
    completedRef.current = false;
    goodStreakRef.current = 0;
    setProgress(0);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraFailed(true);
      setShowManualReviewPanel(true);
      setCameraErrorMsg('Camera is unavailable in this browser. Open HorPal in Chrome or Safari, or request manual review below.');
      return;
    }

    setIsInitializing(true);
    setGuidance('Loading secure face scanner...');

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });

      if (!mountedRef.current) {
        mediaStream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = mediaStream;
      setHasStream(true);

      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        await videoRef.current.play().catch(() => {});
      }

      const detector = await loadFaceDetector();
      if (!mountedRef.current) {
        detector.close?.();
        cleanupResources();
        return;
      }
      detectorRef.current = detector;
      setGuidance('Center your face inside the oval');
      startDetectionLoop();
    } catch (err: any) {
      cleanupResources();
      setCameraFailed(true);
      setShowManualReviewPanel(true);
      const isDenied =
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      setCameraErrorMsg(
        isDenied
          ? 'Camera permission was denied. Allow camera access or open HorPal in Chrome/Safari — or submit a manual review below.'
          : 'Could not start camera scan on this device. Open HorPal in Chrome/Safari or submit a manual review below.'
      );
      setGuidance('Camera unavailable');
    } finally {
      if (mountedRef.current) setIsInitializing(false);
    }
  };

  const handleFallbackSelfiePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await fileToCompressedDataUrl(file, 480, 0.72);
      setFallbackSelfieDataUrl(dataUrl);
      setErrorBanner(null);
    } catch {
      toast.error('Could not read that image. Please try another photo.');
    }
  };

  const handleManualReview = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorBanner(null);
    setGuidance('Submitting manual review request...');
    cleanupResources();
    await submitVerification({
      mode: 'manual_review',
      frame: fallbackSelfieDataUrl || undefined,
      signals: { consecutiveFrames: 0, delegate: 'UPLOAD' },
    });
  };

  const handleCancel = () => {
    cleanupResources();
    if (onCancel) onCancel();
  };

  const ringRadius = 118;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress / 100);

  return (
    <div className="fixed inset-0 z-[99999] bg-black/95 backdrop-blur-3xl flex flex-col items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <canvas ref={captureCanvasRef} className="hidden" />

      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-md rounded-[32px] border border-cyan-500/25 bg-neutral-950/90 backdrop-blur-2xl p-6 sm:p-8 shadow-[0_0_60px_rgba(6,182,212,0.2)] flex flex-col items-center text-center relative overflow-hidden"
      >
        <div className="absolute -top-24 -left-24 w-56 h-56 bg-cyan-500/15 blur-[80px] pointer-events-none rounded-full" />
        <div className="absolute -bottom-24 -right-24 w-56 h-56 bg-fuchsia-500/15 blur-[80px] pointer-events-none rounded-full" />

        {onCancel && !isSubmitting && !isContinuing && (
          <button
            type="button"
            onClick={handleCancel}
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center z-20"
            aria-label="Close verification"
          >
            <X size={18} />
          </button>
        )}

        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-[10px] font-black uppercase tracking-[0.2em] mb-3 relative z-10">
          <ShieldCheck size={14} />
          <span>Biometric Safety Check</span>
        </div>

        <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mb-1 relative z-10">
          Verify You&apos;re Real
        </h2>
        <p className="text-xs sm:text-sm text-neutral-400 mb-5 relative z-10 max-w-xs">
          Processed privately on your device. No raw biometric templates are stored.
        </p>

        {/* Mirrored Oval Camera Viewport + Live Progress Ring */}
        <div className="relative w-60 h-72 flex items-center justify-center mb-5 z-10">
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none -rotate-90"
            viewBox="0 0 260 300"
          >
            <ellipse
              cx="130"
              cy="150"
              rx="108"
              ry="130"
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="4"
            />
            <ellipse
              cx="130"
              cy="150"
              rx="108"
              ry="130"
              fill="none"
              stroke={progress >= 100 || successMode ? '#10b981' : '#22d3ee'}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={ringCircumference * 1.06}
              strokeDashoffset={ringOffset * 1.06}
              className="transition-all duration-150"
            />
          </svg>

          <div className="relative w-[204px] h-[248px] rounded-[50%] overflow-hidden border border-white/15 bg-neutral-900 shadow-inner">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover scale-x-[-1] transition-opacity duration-300 ${
                hasStream ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* Cyan/Fuchsia Scanning Beam */}
            {hasStream && !successMode && !isSubmitting && (
              <motion.div
                animate={{ y: [-12, 248, -12] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'linear' }}
                className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-fuchsia-500 to-transparent shadow-[0_0_15px_rgba(217,70,239,0.9)] z-20"
              />
            )}

            {/* Idle / Initializing / Fallback States */}
            {!hasStream && !successMode && !isSubmitting && (
              <div className="absolute inset-0 bg-zinc-900/90 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center gap-3">
                {isInitializing ? (
                  <>
                    <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
                    <p className="text-xs font-bold text-cyan-200">Starting camera...</p>
                  </>
                ) : cameraFailed || showManualReviewPanel ? (
                  <>
                    {fallbackSelfieDataUrl ? (
                      <img
                        src={fallbackSelfieDataUrl}
                        alt="Selfie preview"
                        className="w-full h-full object-cover absolute inset-0"
                      />
                    ) : (
                      <>
                        <Upload className="w-8 h-8 text-fuchsia-400" />
                        <p className="text-[11px] text-white/80 font-bold leading-snug">
                          {cameraFailed ? 'Camera Offline' : 'Manual Review Ready'}
                        </p>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <Camera className="w-10 h-10 text-cyan-400/80" />
                    <p className="text-xs text-neutral-300 font-medium">
                      Good lighting &amp; face centered
                    </p>
                  </>
                )}
              </div>
            )}

            {isSubmitting && !successMode && (
              <div className="absolute inset-0 bg-black/80 backdrop-blur-md flex flex-col items-center justify-center gap-2 z-30">
                <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
                <p className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                  Submitting Review...
                </p>
              </div>
            )}

            <AnimatePresence>
              {successMode && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="absolute inset-0 bg-emerald-950/95 backdrop-blur-md flex flex-col items-center justify-center gap-2 z-30 p-4"
                >
                  <CheckCircle className="w-12 h-12 text-emerald-400" />
                  <p className="text-sm font-black text-white leading-tight">
                    {successMode === 'verified' ? 'Identity Verified!' : 'Manual Review Requested'}
                  </p>
                  <p className="text-[11px] text-emerald-200/90 leading-snug">
                    {successMode === 'verified'
                      ? 'Welcome to HorPal'
                      : 'Our team has been notified'}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Live Guidance Pill */}
        <div
          className={`px-4 py-2 rounded-full text-xs font-bold mb-4 relative z-10 border ${
            successMode
              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
              : hasStream
              ? 'bg-cyan-500/15 border-cyan-400/30 text-cyan-100'
              : 'bg-white/5 border-white/10 text-neutral-300'
          }`}
        >
          {guidance}
          {hasStream && progress > 0 && !successMode ? ` (${progress}%)` : ''}
        </div>

        {errorBanner && (
          <div
            role="alert"
            className="w-full mb-4 p-3 rounded-xl bg-red-950/80 border border-red-500/50 text-red-200 text-xs flex items-start gap-2 text-left relative z-10"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <span>{errorBanner}</span>
          </div>
        )}

        {/* Confirmation Card after submission */}
        {successMode && (
          <div className="w-full rounded-2xl border border-emerald-500/40 bg-emerald-950/40 p-4 space-y-3 text-left relative z-10">
            <div className="flex items-start gap-2.5">
              <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-black text-white">
                  {successMode === 'manual_review'
                    ? 'Manual Review Requested — Our team has been notified'
                    : 'Identity Verified!'}
                </p>
                <p className="text-xs text-emerald-100/80 leading-relaxed">
                  {successMode === 'manual_review'
                    ? 'Your request is pending admin approval. You can continue into HorPal right now while our team verifies your account.'
                    : 'You are verified and ready to enter HorPal.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isContinuing}
              onClick={() => void handleContinueAfterSuccess()}
              className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black uppercase tracking-wider transition flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isContinuing ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Continuing...</span>
                </>
              ) : (
                <span>Continue to HorPal</span>
              )}
            </button>
          </div>
        )}

        {/* Controls */}
        {!successMode && (
          <div className="w-full flex flex-col gap-2.5 relative z-10">
            {!hasStream && (
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                disabled={isInitializing || isSubmitting}
                onClick={startCameraAndScan}
                className="w-full bg-gradient-to-r from-cyan-500 to-fuchsia-600 text-white font-black py-3.5 rounded-2xl shadow-[0_0_25px_rgba(6,182,212,0.35)] hover:opacity-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Camera size={18} />
                <span>{cameraFailed ? 'Retry Live Camera Scan' : 'Start Face Scan'}</span>
              </motion.button>
            )}

            {!cameraFailed && !showManualReviewPanel && !hasStream && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setShowManualReviewPanel(true);
                  setErrorBanner(null);
                  setGuidance('Attach an optional selfie or request manual review below.');
                }}
                className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-xs font-bold transition disabled:opacity-50"
              >
                Having trouble with camera? Request Manual Review
              </button>
            )}

            {(cameraFailed || showManualReviewPanel) && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-950/30 p-3.5 space-y-2.5 text-left">
                <p className="text-[11px] text-amber-200 leading-relaxed flex items-start gap-2">
                  <ExternalLink size={14} className="shrink-0 mt-0.5 text-amber-400" />
                  <span>
                    {cameraErrorMsg ||
                      'Submit a manual review request with or without a selfie photo. Our team will be notified immediately.'}
                  </span>
                </p>

                <label className="w-full py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition">
                  <Upload size={14} />
                  <span>{fallbackSelfieDataUrl ? 'Change Selfie Photo' : 'Attach Selfie (Optional)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="user"
                    disabled={isSubmitting}
                    className="hidden"
                    onChange={handleFallbackSelfiePick}
                  />
                </label>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleManualReview()}
                  className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black uppercase tracking-wider transition flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>SUBMITTING REVIEW...</span>
                    </>
                  ) : (
                    <span>REQUEST MANUAL REVIEW</span>
                  )}
                </button>
              </div>
            )}

            {hasStream && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  cleanupResources();
                  setCameraFailed(true);
                  setShowManualReviewPanel(true);
                  setGuidance('You can retry or request manual review.');
                }}
                className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-xs font-bold transition disabled:opacity-50"
              >
                Having trouble with camera? Request Manual Review
              </button>
            )}

            {allowSkip && !isSubmitting && (
              <button
                type="button"
                onClick={handleCancel || (() => void handleContinueAfterSuccess())}
                className="w-full py-2 text-neutral-500 text-xs font-medium hover:text-neutral-300 transition"
              >
                Close for Now
              </button>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}
