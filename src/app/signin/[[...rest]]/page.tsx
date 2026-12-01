import { SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { Logo } from "@/components/ui";

export default async function SignInPage() {
  const { userId } = await auth();
  if (userId) redirect("/");

  return (
    <div className="grid min-h-[80dvh] place-items-center">
      <div className="flex w-full max-w-md animate-fade-up flex-col items-center">
        <div className="mb-8">
          <Logo />
        </div>
        <SignIn routing="path" path="/signin" withSignUp fallbackRedirectUrl="/" />
        <p className="mt-6 flex items-center gap-1.5 text-center text-xs text-zinc-500">
          <ShieldCheck className="size-3.5" />
          Seat Board never asks for your Claude login.
        </p>
      </div>
    </div>
  );
}
