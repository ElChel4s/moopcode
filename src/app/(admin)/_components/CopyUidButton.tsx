"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyUidButtonProps {
  uid: string;
}

export function CopyUidButton({ uid }: CopyUidButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(uid);
      } else {
        const temp = document.createElement("textarea");
        temp.value = uid;
        temp.setAttribute("readonly", "true");
        temp.style.position = "fixed";
        temp.style.opacity = "0";
        document.body.appendChild(temp);
        temp.select();
        document.execCommand("copy");
        document.body.removeChild(temp);
      }
      setCopied(true);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copiar UID del operador"
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border transition-colors shrink-0 ${
        copied
          ? "bg-[#0D5C54]/12 border-[#0D5C54]/30 text-[#0D5C54]"
          : "bg-[#F8F9FA] border-[#13191B]/18 text-[#4B555B] hover:border-[#832158] hover:text-[#832158]"
      }`}
    >
      {copied ? (
        <>
          <Check className="h-3 w-3" />
          <span>Copiado</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" />
          <span>Copiar UID</span>
        </>
      )}
    </button>
  );
}
