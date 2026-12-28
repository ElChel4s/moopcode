"use client";

import { useEffect } from "react";

export interface ToastBannerProps {
  message: string;
  visible: boolean;
  onClose?: () => void;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

export function ToastBanner({
  message,
  visible,
  onClose,
  durationMs = 3000,
  actionLabel,
  onAction,
}: ToastBannerProps) {
  useEffect(() => {
    if (!visible || !onClose || durationMs <= 0) {
      return;
    }
    const timer = setTimeout(onClose, durationMs);
    return () => clearTimeout(timer);
  }, [visible, onClose, durationMs, message]);

  if (!visible) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-5 right-5 z-50 bg-[#13191B] text-[#F8F9FA] px-4 py-3 rounded-tl-2xl rounded-br-2xl rounded-tr-sm rounded-bl-sm shadow-xl text-sm flex items-center gap-3 border border-white/10"
    >
      <span
        aria-hidden="true"
        className="w-2 h-2 bg-[#832158] rotate-45 inline-block shrink-0"
      />
      <span>{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="ml-1 px-2.5 py-1 text-xs font-semibold bg-[#0D5C54] text-white rounded-md hover:opacity-90 shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
