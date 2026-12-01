"use client";

import { CircleCheck, CircleAlert, LoaderCircle } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import type { ActionResult } from "@/lib/action-result";
import { buttonClass, cn, type ButtonSize, type ButtonVariant } from "@/lib/cn";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

/** Form wrapper for server actions that shows a toast with the result. */
export function ActionForm({
  action,
  children,
  className,
  onSuccess,
  inlineError,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  onSuccess?: (result: NonNullable<ActionResult>) => void;
  /** Also show errors inside the form (needed inside modal dialogs, which sit above toasts). */
  inlineError?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const [toast, setToast] = useState<NonNullable<ActionResult> | null>(null);

  useEffect(() => {
    if (!state) return;
    setToast(state);
    if (state.ok) onSuccess?.(state);
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <>
      <form action={formAction} className={className}>
        {children}
        {inlineError && state && !state.ok ? (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-rose-600">
            <CircleAlert className="size-4 shrink-0" />
            {state.message}
          </p>
        ) : null}
      </form>
      {toast && typeof document !== "undefined" ? createPortal(<Toast result={toast} />, document.body) : null}
    </>
  );
}

function Toast({ result }: { result: NonNullable<ActionResult> }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
      <div
        role="status"
        className={cn(
          "pointer-events-auto flex max-w-md animate-toast-in items-start gap-2.5 rounded-xl px-4 py-3 text-sm shadow-lg ring-1",
          result.ok ? "bg-zinc-900 text-white ring-zinc-900" : "bg-white text-rose-700 ring-rose-200",
        )}
      >
        {result.ok ? (
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-400" />
        ) : (
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
        )}
        <span>{result.message}</span>
      </div>
    </div>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  size = "md",
  className,
  name,
  value,
  icon,
}: {
  children: React.ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  name?: string;
  value?: string;
  icon?: React.ReactNode;
}) {
  const { pending, data } = useFormStatus();
  const mine = pending && (!name || data?.get(name) === value);
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      className={buttonClass(variant, size, className)}
    >
      {mine ? <LoaderCircle className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}
