import { useEffect, useRef, type ReactNode } from 'react'

// The prototype's .overlay and .modal, on a native <dialog>: showModal()
// gives focus trapping, Esc to close and an inert page behind it
export function Modal({
  title,
  children,
  onClose,
  actions,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  actions: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const downOnBackdrop = useRef(false)
  // No close() on cleanup: it fires the close event, so StrictMode's second
  // effect run would close the dialog it just opened. Unmounting removes it.
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onClose={onClose}
      // A click on the backdrop (the dialog itself, outside the box) closes
      // it; only one that also started there, so a text selection dragged
      // out of a field doesn't close it
      onPointerDown={(e) => (downOnBackdrop.current = e.target === ref.current)}
      onClick={(e) => downOnBackdrop.current && e.target === ref.current && onClose()}
      className="m-auto w-[min(480px,calc(100%-32px))] max-h-[calc(100vh-32px)] overflow-auto rounded-[14px] border bg-card p-0 text-foreground shadow-[0_20px_50px_rgba(0,0,0,.3)] backdrop:bg-[rgba(10,15,10,.5)]"
    >
      <div className="flex flex-col gap-3.5 px-[22px] py-5">
        <h2 id="modal-title" className="text-[17px]">
          {title}
        </h2>
        {children}
        <div className="flex flex-wrap justify-end gap-2">{actions}</div>
      </div>
    </dialog>
  )
}
