import { useRef, useState, useCallback, useEffect } from "react";

/**
 * Real-time corner marker detection using OpenCV.js.
 * Runs on an interval, debounces across 3 consecutive frames.
 */
export function useMarkerDetect(intervalMs = 500) {
  const [cornersDetected, setCornersDetected] = useState(false);
  const [cornerCount, setCornerCount] = useState(0);
  const [cvReady, setCvReady] = useState(!!window.cv);

  const intervalRef = useRef(null);
  const detectCountRef = useRef(0);
  const triggerRef = useRef(null); // callback when 3 frames confirmed

  // Wait for OpenCV.js to load
  useEffect(() => {
    if (window.cv) {
      setCvReady(true);
      return;
    }
    const check = setInterval(() => {
      if (window.cv) {
        setCvReady(true);
        clearInterval(check);
      }
    }, 500);
    return () => clearInterval(check);
  }, []);

  // Quick corner detection on a video frame
  const findCornersQuick = useCallback((grayMat, cv) => {
    const blurred = new cv.Mat();
    cv.GaussianBlur(grayMat, blurred, new cv.Size(5, 5), 0);

    const thresh = new cv.Mat();
    cv.threshold(blurred, thresh, 40, 255, cv.THRESH_BINARY_INV);

    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();
    cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    let candidates = [];
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      const area = cv.contourArea(contour);
      if (area > 200 && area < 30000) {
        const peri = cv.arcLength(contour, true);
        const approx = new cv.Mat();
        cv.approxPolyDP(contour, approx, 0.05 * peri, true);
        if (approx.rows === 4) {
          candidates.push(true);
        }
        approx.delete();
      }
      contour.delete();
    }

    contours.delete();
    hierarchy.delete();
    blurred.delete();
    thresh.delete();

    return candidates.length;
  }, []);

  /**
   * Start real-time detection on a video element.
   * @param {HTMLVideoElement} videoEl
   * @param {HTMLCanvasElement} canvasEl
   * @param {Function} onConfirmed - called when 3 consecutive frames detect 4 corners
   */
  const startDetection = useCallback((videoEl, canvasEl, onConfirmed) => {
    if (intervalRef.current || !cvReady) return;

    triggerRef.current = onConfirmed;

    intervalRef.current = setInterval(() => {
      if (!videoEl || !window.cv || videoEl.readyState < 2) return;

      canvasEl.width = 640;
      canvasEl.height = 480;
      const ctx = canvasEl.getContext("2d");
      ctx.drawImage(videoEl, 0, 0, 640, 480);

      const cv = window.cv;
      const src = cv.imread(canvasEl);
      const gray = new cv.Mat();
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

      const count = findCornersQuick(gray, cv);
      setCornerCount(count);

      if (count >= 4) {
        detectCountRef.current++;
        setCornersDetected(true);

        if (detectCountRef.current >= 3 && triggerRef.current) {
          triggerRef.current();
        }
      } else {
        detectCountRef.current = Math.max(0, detectCountRef.current - 1);
        setCornersDetected(detectCountRef.current > 0);
      }

      src.delete();
      gray.delete();
    }, intervalMs);
  }, [cvReady, findCornersQuick, intervalMs]);

  const stopDetection = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    detectCountRef.current = 0;
    setCornersDetected(false);
    setCornerCount(0);
  }, []);

  return {
    cvReady,
    cornersDetected,
    cornerCount,
    startDetection,
    stopDetection,
  };
}
