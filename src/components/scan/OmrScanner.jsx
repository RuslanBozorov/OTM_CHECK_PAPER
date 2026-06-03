import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Camera, Loader2, Scan, Zap } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useCamera } from "@/hooks/useCamera";
import { useMarkerDetect } from "@/hooks/useMarkerDetect";
import MarkerOverlay from "./MarkerOverlay";
import ResultView from "./ResultView";

// Ngrok URL (.env dan o'qiladi) yoki local proxy fallback
const API_BASE = import.meta.env.VITE_OMR_API_URL || "";

/**
 * OMR Scanner component.
 * Uses useCamera + useMarkerDetect hooks.
 * Sends image to backend for processing, falls back to client-side OpenCV.js.
 *
 * Props:
 *   test: { subjects: [...] } — test configuration
 *   onScanned: ({ answers, student_name, roll_number, class_name, confidence }) => void
 */
export default function OmrScanner({ test, onScanned }) {
  const { videoRef, canvasRef, hasCamera, startCamera, stopCamera, captureFrame } = useCamera();
  const { cvReady, cornersDetected, cornerCount, startDetection, stopDetection } = useMarkerDetect();

  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [scanProgress, setScanProgress] = useState("");
  const [previewImage, setPreviewImage] = useState(null);
  const [autoScanMode, setAutoScanMode] = useState(true);

  // Called when 3 consecutive frames detect 4 corners
  const onCornersConfirmed = useCallback(() => {
    stopDetection();
    setScanning(true);
    captureAndProcess();
  }, []);

  const handleStartCamera = async () => {
    await startCamera();
    // Detection starts after camera is ready — use setTimeout to let videoRef populate
    setTimeout(() => {
      if (autoScanMode && videoRef.current && canvasRef.current && cvReady) {
        startDetection(videoRef.current, canvasRef.current, onCornersConfirmed);
      }
    }, 500);
  };

  const handleStopCamera = () => {
    stopDetection();
    stopCamera();
  };

  // Capture frame and send to backend (primary) or client-side fallback
  const captureAndProcess = useCallback(async () => {
    if (!test?.subjects) return;

    setScanProgress("Screenshot olinmoqda...");

    const captured = await captureFrame();
    if (!captured) {
      toast.error("Rasm olib bo'lmadi");
      setScanning(false);
      return;
    }

    setPreviewImage(captured.dataUrl);

    // 1) Primary: send to backend
    try {
      setScanProgress("Serverda OMR ishlanmoqda...");

      const formData = new FormData();
      formData.append("image", captured.blob, "omr.jpg");
      formData.append("subjects", JSON.stringify(test.subjects || []));

      const res = await fetch(`${API_BASE}/api/omr/process`, {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Server xatolik");

      const answersObj = data.answers || {};
      const confidenceRatio = typeof data.confidence === "number" ? data.confidence : 0;
      const confidence = confidenceRatio > 0.8 ? "high" : confidenceRatio > 0.5 ? "medium" : "low";

      if (data.preview) setPreviewImage(data.preview);

      onScanned({
        answers: answersObj,
        student_name: "",
        roll_number: "",
        class_name: "",
        confidence,
      });

      setScanResult(data);
      setScanProgress("");
      toast.success(`Skanerlash tugadi! ${data.totalDetected || 0} javob aniqlandi.`);
      setScanning(false);
      return;
    } catch (err) {
      console.error("Server OMR error:", err);
      toast.error("Server OMR ishlamadi. Client fallback.");
    }

    // 2) Fallback: client-side OpenCV.js
    await clientSideFallback(captured.dataUrl);
  }, [test, onScanned, captureFrame]);

  // Client-side OpenCV.js fallback
  const clientSideFallback = async (dataUrl) => {
    setScanProgress("OpenCV yuklanmoqda...");
    let cv = window.cv;
    if (!cv) {
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 500));
        if (window.cv) { cv = window.cv; break; }
      }
      if (!cv) {
        toast.error("OpenCV yuklanmadi.");
        setScanning(false);
        return;
      }
    }

    try {
      setScanProgress("Rasm tahlil qilinmoqda...");
      const img = new Image();
      img.src = dataUrl;
      await new Promise((r) => { img.onload = r; });

      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);

      const src = cv.imread(canvas);
      const gray = new cv.Mat();
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);

      setScanProgress("Burchak markerlari qidirilmoqda...");
      const corners = findCorners(gray, cv);

      if (corners.length < 4) {
        src.delete(); gray.delete();
        toast.error("4 ta burchak markeri topilmadi.");
        setScanning(false);
        setScanProgress("");
        return;
      }

      setScanProgress("Perspektiva to'g'rilanmoqda...");
      const warped = warpPerspective(src, corners, cv);

      setScanProgress("Javoblar aniqlanmoqda...");
      const answers = detectAllAnswers(warped, test, cv);

      const confidence = answers.confidence > 0.8 ? "high" : answers.confidence > 0.5 ? "medium" : "low";

      onScanned({
        answers: answers.map,
        student_name: "",
        roll_number: "",
        class_name: "",
        confidence,
      });

      setScanResult(answers);
      setScanProgress("");
      toast.success(`${answers.totalDetected} javob aniqlandi.`);

      src.delete(); gray.delete(); warped.delete();
    } catch (err) {
      console.error("OpenCV error:", err);
      toast.error("Skanerlashda xatolik: " + err.message);
      setScanProgress("");
    }

    setScanning(false);
  };

  const resetScan = () => {
    setScanResult(null);
    setPreviewImage(null);
    setScanProgress("");
    if (!hasCamera) handleStartCamera();
  };

  // === Client-side OpenCV algorithms (fallback) ===

  function findCorners(grayMat, cv) {
    const blurred = new cv.Mat();
    cv.GaussianBlur(grayMat, blurred, new cv.Size(5, 5), 0);
    const edges = new cv.Mat();
    cv.Canny(blurred, edges, 50, 150);
    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();
    cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    let candidates = [];
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      const area = cv.contourArea(contour);
      if (area > 500 && area < 50000) {
        const peri = cv.arcLength(contour, true);
        const approx = new cv.Mat();
        cv.approxPolyDP(contour, approx, 0.03 * peri, true);
        if (approx.rows === 4) {
          const pts = [];
          for (let j = 0; j < 4; j++) {
            pts.push({ x: approx.data32S[j * 2], y: approx.data32S[j * 2 + 1] });
          }
          candidates.push(pts);
        }
        approx.delete();
      }
    }
    contours.delete(); hierarchy.delete(); blurred.delete(); edges.delete();

    if (candidates.length >= 4) {
      candidates.sort((a, b) => {
        const aA = Math.abs((a[1].x - a[0].x) * (a[2].y - a[0].y) - (a[2].x - a[0].x) * (a[1].y - a[0].y));
        const aB = Math.abs((b[1].x - b[0].x) * (b[2].y - b[0].y) - (b[2].x - b[0].x) * (b[1].y - b[0].y));
        return aB - aA;
      });
      return candidates.slice(0, 4);
    }
    return candidates;
  }

  function sortCorners(pts) {
    const sorted = [...pts].sort((a, b) => a.y - b.y);
    const top = sorted.slice(0, 2).sort((a, b) => a.x - b.x);
    const bottom = sorted.slice(2).sort((a, b) => a.x - b.x);
    return [top[0], top[1], bottom[1], bottom[0]];
  }

  function warpPerspective(src, corners, cv) {
    const sorted = sortCorners(corners);
    const [tl, tr, br, bl] = sorted;
    const width = Math.max(
      Math.sqrt((br.x - bl.x) ** 2 + (br.y - bl.y) ** 2),
      Math.sqrt((tr.x - tl.x) ** 2 + (tr.y - tl.y) ** 2)
    );
    const height = Math.max(
      Math.sqrt((tr.x - br.x) ** 2 + (tr.y - br.y) ** 2),
      Math.sqrt((tl.x - bl.x) ** 2 + (tl.y - bl.y) ** 2)
    );
    const dstTri = new cv.Mat(4, 1, cv.CV_32FC2);
    dstTri.data32F[0] = 0; dstTri.data32F[1] = 0;
    dstTri.data32F[2] = width; dstTri.data32F[3] = 0;
    dstTri.data32F[4] = width; dstTri.data32F[5] = height;
    dstTri.data32F[6] = 0; dstTri.data32F[7] = height;
    const srcTri = new cv.Mat(4, 1, cv.CV_32FC2);
    srcTri.data32F[0] = tl.x; srcTri.data32F[1] = tl.y;
    srcTri.data32F[2] = tr.x; srcTri.data32F[3] = tr.y;
    srcTri.data32F[4] = br.x; srcTri.data32F[5] = br.y;
    srcTri.data32F[6] = bl.x; srcTri.data32F[7] = bl.y;
    const M = cv.getPerspectiveTransform(srcTri, dstTri);
    const warped = new cv.Mat();
    cv.warpPerspective(src, warped, M, new cv.Size(width, height));
    srcTri.delete(); dstTri.delete(); M.delete();
    return warped;
  }

  function detectAllAnswers(warped, test, cv) {
    const gray = new cv.Mat();
    cv.cvtColor(warped, gray, cv.COLOR_RGBA2GRAY, 0);
    const thresh = new cv.Mat();
    cv.adaptiveThreshold(gray, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 21, 7);

    const answers = { map: {}, allOptions: {}, totalDetected: 0, totalQuestions: 0, confidence: 0 };
    const w = warped.cols, h = warped.rows;
    const mt = h * 0.1, mb = h * 0.95, ml = w * 0.05, mr = w * 0.95;

    test.subjects.forEach((sub, subIdx) => {
      sub.sections?.forEach((sec, secIdx) => {
        const key = `${subIdx}-${secIdx}`;
        answers.map[key] = {};
        answers.allOptions[key] = [];
        const count = sec.question_count || 0;
        answers.totalQuestions += count;
        const isMcq = sec.question_type === "mcq4" || sec.question_type === "mcq5";
        const isTF = sec.question_type === "true_false";
        const opts = isMcq ? (sec.question_type === "mcq5" ? 5 : 4) : isTF ? 2 : 0;
        const secH = (mb - mt) / Math.max(test.subjects.reduce((s, sub) => s + (sub.sections?.length || 1), 0), 1);
        const qpr = Math.min(count, 20);
        const cw = (mr - ml) / (opts + 1);
        const ch = secH / (Math.ceil(count / qpr) + 1);

        for (let q = 0; q < count; q++) {
          const row = Math.floor(q / qpr);
          const y = mt + row * ch + ch * 0.3;
          let best = { letter: "", confidence: 0 };
          const qOpts = [];

          for (let opt = 0; opt < opts; opt++) {
            const x = ml + (opt + 1) * cw;
            const r = cw * 0.25;
            let filled = 0, total = 0;
            for (let dy = -r; dy <= r; dy++) {
              for (let dx = -r; dx <= r; dx++) {
                if (dx * dx + dy * dy <= r * r) {
                  const px = Math.floor(x + dx), py = Math.floor(y + dy);
                  if (px >= 0 && px < w && py >= 0 && py < h) {
                    total++;
                    if (thresh.ucharPtr(py, px)[0] > 128) filled++;
                  }
                }
              }
            }
            const ratio = total > 0 ? filled / total : 0;
            const letter = isTF ? (opt === 0 ? "T" : "F") : String.fromCharCode(65 + opt);
            qOpts.push({ option: letter, filled: ratio > 0.3, confidence: Math.round(ratio * 1000) / 1000 });
            if (ratio > best.confidence) best = { letter, confidence: ratio };
          }

          answers.allOptions[key].push(qOpts);
          if (best.confidence > 0.35) {
            answers.map[key][q] = best.letter;
            answers.totalDetected++;
          } else {
            answers.map[key][q] = "";
          }
        }
      });
    });

    answers.confidence = answers.totalQuestions > 0 ? answers.totalDetected / answers.totalQuestions : 0;
    gray.delete(); thresh.delete();
    return answers;
  }

  // === Render ===

  if (!cvReady) {
    return (
      <Card className="p-6 text-center">
        <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">OpenCV.js yuklanmoqda...</p>
      </Card>
    );
  }

  if (scanResult && previewImage) {
    return <ResultView previewImage={previewImage} scanResult={scanResult} onReset={resetScan} />;
  }

  return (
    <Card className="p-4">
      {/* Mode selector */}
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs text-muted-foreground">Skanerlash rejimi</span>
        <div className="flex gap-2">
          <Button size="sm" variant={autoScanMode ? "default" : "outline"}
            onClick={() => setAutoScanMode(true)} className="gap-1 h-7 text-xs">
            <Zap className="w-3 h-3" /> Avtomatik
          </Button>
          <Button size="sm" variant={!autoScanMode ? "default" : "outline"}
            onClick={() => setAutoScanMode(false)} className="gap-1 h-7 text-xs">
            <Scan className="w-3 h-3" /> Qo'lda
          </Button>
        </div>
      </div>

      {/* Video preview */}
      <div className={cn(
        "aspect-video bg-muted rounded-lg overflow-hidden relative mb-4",
        cornersDetected && "ring-4 ring-green-500"
      )}>
        {hasCamera ? (
          <>
            <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            <canvas ref={canvasRef} className="hidden" />
            {autoScanMode && <MarkerOverlay cornersDetected={cornersDetected} />}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
            <Camera className="w-12 h-12 mb-3 opacity-30" />
            <p className="text-sm">Kamerani yoqing</p>
          </div>
        )}

        {scanning && (
          <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
            <div className="text-center text-white">
              <Loader2 className="w-8 h-8 animate-spin mx-auto mb-2" />
              <p className="text-sm font-medium">{scanProgress || "Skanerlanmoqda..."}</p>
            </div>
          </div>
        )}
      </div>

      {scanProgress && (
        <div className="mb-3 text-xs text-center text-muted-foreground">{scanProgress}</div>
      )}

      {/* Corner count */}
      {hasCamera && !scanning && (
        <div className="mb-3 text-center">
          <span className={cn(
            "inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium",
            cornerCount >= 4 ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"
          )}>
            <span className="w-2 h-2 rounded-full bg-current" />
            {cornerCount} / 4 burchak topildi
          </span>
        </div>
      )}

      {/* Controls */}
      <div className="flex gap-2">
        {!hasCamera && !previewImage && (
          <Button onClick={handleStartCamera} className="flex-1 gap-2">
            <Camera className="w-4 h-4" /> Kamerani yoqish
          </Button>
        )}
        {hasCamera && !autoScanMode && (
          <>
            <Button onClick={handleStopCamera} variant="outline" className="flex-1">O'chirish</Button>
            <Button onClick={() => { stopDetection(); setScanning(true); captureAndProcess(); }}
              disabled={scanning} className="flex-1 gap-2">
              {scanning ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Jarayonda...</>
              ) : (
                <><Scan className="w-4 h-4" /> Skanerlash</>
              )}
            </Button>
          </>
        )}
        {hasCamera && autoScanMode && (
          <Button onClick={handleStopCamera} variant="outline" className="flex-1 gap-2">
            <Camera className="w-4 h-4" /> Kamerani o'chirish
          </Button>
        )}
        {previewImage && !scanning && (
          <Button onClick={resetScan} className="w-full gap-2">
            Qayta skanerlash
          </Button>
        )}
      </div>

      <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
        <p className="text-xs text-blue-800">
          <strong>Maslahat:</strong> 4 ta qora burchak markerlari ko'rinadigan bo'lishi kerak.
          {autoScanMode && " Burchaklar to'g'ri kelganda avtomatik skanerlanadi."}
        </p>
      </div>
    </Card>
  );
}
