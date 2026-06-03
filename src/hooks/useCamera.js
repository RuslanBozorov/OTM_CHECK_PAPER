import { useRef, useState, useCallback } from "react";
import { toast } from "sonner";

/**
 * Camera hook for OMR scanning.
 * Manages getUserMedia, stream lifecycle, and frame capture.
 */
export function useCamera() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const [hasCamera, setHasCamera] = useState(false);

  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1280, min: 640 },
          height: { ideal: 720, min: 480 },
        },
        audio: false,
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        streamRef.current = stream;
        videoRef.current.setAttribute("playsinline", "true");
        videoRef.current.setAttribute("autoplay", "true");
        videoRef.current.setAttribute("muted", "true");
        await videoRef.current.play();
        setHasCamera(true);
      }
    } catch (err) {
      if (err.name === "NotAllowedError") {
        toast.error("Kamera ruxsati rad etildi.");
      } else if (err.name === "NotFoundError") {
        toast.error("Kamera topilmadi.");
      } else {
        toast.error("Kamera ochilmadi: " + err.message);
      }
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setHasCamera(false);
  }, []);

  /**
   * Capture current video frame to a JPEG blob.
   * @param {number} quality - JPEG quality 0-1 (default 0.9)
   * @returns {Promise<{blob: Blob, dataUrl: string}|null>}
   */
  const captureFrame = useCallback(async (quality = 0.9) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return null;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0);

    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );

    return blob ? { blob, dataUrl } : null;
  }, []);

  return {
    videoRef,
    canvasRef,
    hasCamera,
    startCamera,
    stopCamera,
    captureFrame,
  };
}
