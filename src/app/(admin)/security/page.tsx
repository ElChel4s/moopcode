import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { getSecurityDashboardDataAction } from "@/modules/auth-rbac/actions";
import { SecurityProfileView } from "@/modules/auth-rbac/ui/SecurityProfileView";

async function SecurityPageContent() {
  await io();
  const result = await getSecurityDashboardDataAction();

  if (!result.success) {
    redirect("/login");
  }

  return <SecurityProfileView initialData={result.data} />;
}

export default function SecurityPage() {
  return (
    <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
      <Suspense
        fallback={
          <ArchitectPanel rail="left" className="p-8 text-sm text-[#4B555B]">
            Cargando perfil de seguridad y dispositivos verificados...
          </ArchitectPanel>
        }
      >
        <SecurityPageContent />
      </Suspense>
    </div>
  );
}
