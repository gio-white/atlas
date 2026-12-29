import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from 'react'

import { LeavingContext, useKept } from '@/components/ui/leaving'
import { cn } from '@/lib/utils'

/** Whether the window is open, and what to do once its content has faded away. */
const WindowContext = createContext<{ open: boolean; onGone?: () => void }>({ open: true })

/**
 * A window in the middle of the screen. It grows in softly and fades away (`.window-pop`), showing
 * its last content while it goes. One rendered only while it is open sits in `<Leaving>`.
 */
function Dialog({
  open = false,
  children,
  ...props
}: Omit<ComponentProps<typeof DialogPrimitive.Root>, 'defaultOpen'>) {
  const leaving = useContext(LeavingContext)
  const shown = open && leaving?.leaving !== true
  return (
    // A window opened from inside this one leaves on its own.
    <LeavingContext.Provider value={null}>
      <WindowContext.Provider value={{ open: shown, onGone: leaving?.onGone }}>
        <DialogPrimitive.Root data-slot="dialog" open={shown} {...props}>
          {children}
        </DialogPrimitive.Root>
      </WindowContext.Provider>
    </LeavingContext.Provider>
  )
}

/** Lives as long as the window is on screen, and says when it is gone. */
function Gone({ onGone }: { onGone: () => void }) {
  const latest = useRef(onGone)
  latest.current = onGone
  useEffect(() => () => latest.current(), [])
  return null
}

function DialogPortal({ ...props }: ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn('window-shade fixed inset-0 z-50 bg-black/50', className)}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content>) {
  const { open, onGone } = useContext(WindowContext)
  const shown: ReactNode = useKept(open, children)
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          'window-pop fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-card border border-line bg-surface p-5 shadow-[var(--shadow-card)]',
          className,
        )}
        {...props}
      >
        {shown}
        {onGone !== undefined && <Gone onGone={onGone} />}
        <DialogPrimitive.Close
          className="absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-ink"
          aria-label="Close"
        >
          <X className="size-4" aria-hidden />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1 pr-8', className)} {...props} />
}

function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn('text-xl font-semibold tracking-tight text-ink', className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('text-sm text-muted', className)} {...props} />
}

/** A window's buttons, the main one last. On a phone, where windows slide up from the bottom, they
 * stay in view at its foot while the rest scrolls. */
function DialogActions({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-actions"
      className={cn('flex flex-wrap items-center justify-end gap-2', className)}
      {...props}
    />
  )
}

export { Dialog, DialogActions, DialogContent, DialogDescription, DialogHeader, DialogTitle }
