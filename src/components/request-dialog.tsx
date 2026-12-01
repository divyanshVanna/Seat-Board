"use client";

import { Send, X } from "lucide-react";
import { useRef } from "react";
import { requestSeat } from "@/app/actions";
import { buttonClass } from "@/lib/cn";
import { ActionForm, SubmitButton } from "./action-form";

export function RequestDialog({
  seatId,
  seatLabel,
  holderName,
  highlight,
}: {
  seatId: string;
  seatLabel: string;
  holderName: string | null;
  highlight?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        className={buttonClass(highlight ? "primary" : "secondary", "sm", "w-full")}
      >
        Request this seat
      </button>

      <dialog
        ref={ref}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl bg-white p-0 shadow-2xl ring-1 ring-zinc-950/10 open:animate-fade-up"
      >
        <ActionForm action={requestSeat} onSuccess={() => ref.current?.close()} inlineError className="p-6">
          <input type="hidden" name="seatId" value={seatId} />
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-zinc-950">Borrow {seatLabel}</h3>
              <p className="mt-1 text-sm text-zinc-500">
                {holderName
                  ? `${holderName} gets a Slack message and can release the seat with one click. If they don't answer, an admin steps in.`
                  : "This seat is unassigned. An admin will assign it to you."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="size-4" />
            </button>
          </div>

          <label className="mt-5 block text-[13px] font-medium text-zinc-700" htmlFor={`note-${seatId}`}>
            What do you need it for? <span className="font-normal text-zinc-400">(optional)</span>
          </label>
          <textarea
            id={`note-${seatId}`}
            name="note"
            rows={3}
            maxLength={280}
            placeholder="e.g. Fixing the payments bug, need ~2 hours"
            className="mt-1.5 w-full resize-none rounded-xl border-0 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 ring-1 ring-inset ring-zinc-200 placeholder:text-zinc-400 focus:bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
          />

          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => ref.current?.close()} className={buttonClass("ghost", "md")}>
              Cancel
            </button>
            <SubmitButton icon={<Send className="size-4" />}>Send request</SubmitButton>
          </div>
        </ActionForm>
      </dialog>
    </>
  );
}
