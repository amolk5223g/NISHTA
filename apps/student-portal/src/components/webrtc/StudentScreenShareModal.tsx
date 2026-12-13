import React from "react";
import { Monitor, AlertCircle, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface StudentScreenShareModalProps {
  incomingRequest: { teacher_id: string; exam_id?: string; request_type?: "screen" | "camera" } | null;
  isSharing: boolean;
  isCameraActive?: boolean;
  isMobile?: boolean;
  onAccept: () => void;
  onReject: () => void;
  onStop: () => void;
  onToggleCamera?: () => void;
}

export const StudentScreenShareModal: React.FC<StudentScreenShareModalProps> = ({
  incomingRequest,
  isSharing,
  onAccept,
  onReject,
  onStop,
}) => {
  const isCamReq = incomingRequest?.request_type === "camera";
  return (
    <>
      {/* 1. Explicit Consent Request Dialog */}
      <Dialog open={!!incomingRequest} onOpenChange={(open) => !open && onReject()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2">
              <Monitor className="w-6 h-6" />
            </div>
            <DialogTitle className="text-lg font-bold">
              {isCamReq ? "Proctor Camera Stream Request" : "Proctor Screen Share Request"}
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground pt-1">
              {isCamReq
                ? "Your exam supervisor requested live webcam access for examination proctoring."
                : "Your exam supervisor has requested to view your desktop display to verify exam integrity."}
            </DialogDescription>
          </DialogHeader>

          <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-3 text-xs text-amber-600 flex items-start gap-2.5 my-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {isCamReq
                ? "If your device has no camera or permission is declined, you can still continue taking the exam."
                : "You will be prompted to select which screen, window, or tab to share. You can stop sharing at any time."}
            </span>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button variant="outline" onClick={onReject} className="text-xs">
              Decline
            </Button>
            <Button onClick={onAccept} className="text-xs font-bold gap-1.5">
              <Monitor className="w-4 h-4" /> {isCamReq ? "Allow Camera" : "Accept & Select Screen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 2. Persistent Live Sharing Banner */}
      {isSharing && (
        <div className="fixed bottom-4 right-4 z-50 bg-emerald-700 text-white px-3.5 py-2.5 rounded-xl shadow-xl flex items-center gap-3 border border-white/20">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            <ShieldAlert className="w-3.5 h-3.5 text-white" />
            <span className="text-[11px] font-bold tracking-wide">SCREEN SHARING ACTIVE</span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={onStop}
            className="h-6 px-2.5 text-[11px] font-bold bg-white text-emerald-800 hover:bg-white/90"
          >
            Stop
          </Button>
        </div>
      )}
    </>
  );
};

