import { Suspense, type ReactNode } from "react";
import { MineralWavesBackground } from "@/core/ui/atoms/MineralWavesBackground";
import { RevolverNavbar } from "@/core/ui/organisms/RevolverNavbar";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen w-full bg-[#E6E8E9] text-[#13191B]">
      <MineralWavesBackground />
      <Suspense fallback={null}>
        <RevolverNavbar />
      </Suspense>
      <main className="relative z-10 w-full pb-24 md:pb-0">{children}</main>
    </div>
  );
}
