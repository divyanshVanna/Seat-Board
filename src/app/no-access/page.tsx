import { SignOutButton } from "@clerk/nextjs";
import { Lock } from "lucide-react";
import { redirect } from "next/navigation";
import { Card, Logo } from "@/components/ui";
import { buttonClass } from "@/lib/cn";
import { getAccess } from "@/lib/session";

export default async function NoAccessPage() {
  const access = await getAccess();
  if (access.status === "signed-out") redirect("/signin");
  if (access.status === "ok") redirect("/");

  return (
    <div className="grid min-h-[80dvh] place-items-center">
      <div className="w-full max-w-sm animate-fade-up">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <Card className="p-8 text-center">
          <div className="mx-auto grid size-11 place-items-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-600/15">
            <Lock className="size-5" />
          </div>
          <h1 className="mt-4 text-lg font-semibold tracking-tight">No access yet</h1>
          <p className="mt-1.5 text-sm text-zinc-500">{access.reason}</p>
          {access.email ? (
            <p className="mt-4 rounded-lg bg-zinc-50 px-3 py-2 font-mono text-[13px] text-zinc-700">{access.email}</p>
          ) : null}
          <SignOutButton redirectUrl="/signin">
            <button className={buttonClass("secondary", "md", "mt-6 w-full")}>Use a different account</button>
          </SignOutButton>
        </Card>
      </div>
    </div>
  );
}
