import { cn } from "@/lib/utils";

/**
 * SVG overlay showing corner marker detection status.
 * Displays animated corner brackets and alignment guide.
 */
export default function MarkerOverlay({ cornersDetected }) {
  return (
    <div className="absolute inset-0 pointer-events-none">
      {!cornersDetected ? (
        <div className="absolute inset-0 border-2 border-white/30 rounded-lg">
          {/* Corner brackets */}
          <div className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-blue-500 rounded-tl-lg" />
          <div className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-blue-500 rounded-tr-lg" />
          <div className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-blue-500 rounded-bl-lg" />
          <div className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-blue-500 rounded-br-lg" />

          {/* Center alignment cross */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
            <div className="w-8 h-0.5 bg-white/50 absolute -translate-x-1/2 -translate-y-1/2" />
            <div className="w-0.5 h-8 bg-white/50 absolute -translate-x-1/2 -translate-y-1/2" />
          </div>
        </div>
      ) : (
        <div className={cn(
          "absolute inset-0 bg-green-500/20 flex items-center justify-center",
          "animate-pulse"
        )}>
          <div className="bg-green-600 text-white px-6 py-3 rounded-lg text-lg font-bold shadow-lg">
            ✓ Burchaklar topildi!
          </div>
        </div>
      )}
    </div>
  );
}
