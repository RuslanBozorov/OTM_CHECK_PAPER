import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CheckCircle2, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Displays scan result: preview image, detected answers, and all-options grid.
 */
export default function ResultView({ previewImage, scanResult, onReset }) {
  if (!scanResult) return null;

  const { totalDetected, confidence, allOptions, dynamicThreshold } = scanResult;
  const totalQuestions = allOptions
    ? Object.values(allOptions).reduce((sum, questions) => sum + questions.length, 0)
    : 0;

  return (
    <Card className="overflow-hidden">
      {previewImage && (
        <div className="relative">
          <img src={previewImage} alt="Scan result" className="w-full" />
        </div>
      )}

      <div className="p-4 space-y-3">
        {/* Summary */}
        <div className="flex items-center gap-2 text-sm">
          <CheckCircle2 className="w-4 h-4 text-green-600" />
          <span>{totalDetected} / {totalQuestions} javob to'ldirilgan</span>
          {confidence !== undefined && (
            <span className={cn(
              "text-xs px-2 py-0.5 rounded-full ml-auto",
              confidence > 0.8 ? "bg-green-100 text-green-700" :
              confidence > 0.5 ? "bg-yellow-100 text-yellow-700" :
              "bg-red-100 text-red-700"
            )}>
              {Math.round(confidence * 100)}%
            </span>
          )}
        </div>

        {/* All options grid */}
        {allOptions && (
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {Object.entries(allOptions).map(([key, questions]) => (
              <div key={key} className="text-xs">
                <p className="font-semibold mb-1">Bo'lim {key}:</p>
                {questions.map((opts, qIdx) => (
                  <div key={qIdx} className="flex gap-1 mb-1">
                    <span className="font-medium w-6">{qIdx + 1}.</span>
                    {opts.map((opt) => (
                      <span
                        key={opt.option}
                        className={cn(
                          "px-2 py-0.5 rounded",
                          opt.filled
                            ? "bg-green-100 text-green-800 font-bold"
                            : "bg-gray-100 text-gray-400"
                        )}
                      >
                        {opt.option}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        {dynamicThreshold && (
          <p className="text-xs text-muted-foreground">
            Dinamik threshold: {dynamicThreshold}
          </p>
        )}

        <Button onClick={onReset} className="w-full gap-2">
          <RotateCcw className="w-4 h-4" /> Qayta skanerlash
        </Button>
      </div>
    </Card>
  );
}
