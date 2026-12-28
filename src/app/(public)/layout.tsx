import type { Metadata } from "next";
import { Instrument_Serif, Plus_Jakarta_Sans, Sora } from "next/font/google";
import type { ReactNode } from "react";

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: ["400"],
  style: ["italic"],
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "MoopCode — Software a medida, Web e Ideas en Código",
  description:
    "Estudio de software a medida. Construimos sistemas de control para negocios reales, páginas web editoriales e ideas personales hechas código.",
};

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${sora.variable} ${instrumentSerif.variable} ${plusJakartaSans.variable} min-h-screen w-full`}
    >
      {children}
    </div>
  );
}
