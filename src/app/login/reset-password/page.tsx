import { MineralWavesBackground } from "@/core/ui/atoms/MineralWavesBackground";
import { ResetPasswordForm } from "@/modules/auth-rbac/ui/ResetPasswordForm";

export default function ResetPasswordPage() {
  return (
    <div className="relative flex min-h-screen w-full items-center justify-center bg-[#E6E8E9] px-5 py-12 text-[#13191B]">
      <MineralWavesBackground />
      <main className="relative z-10 flex w-full max-w-md justify-center">
        <ResetPasswordForm />
      </main>
    </div>
  );
}
