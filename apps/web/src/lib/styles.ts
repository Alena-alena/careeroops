// The prototype's shared building blocks (careeroops-proto.html), as class
// strings, so every page draws a card, a pill or a button the same way.
// shadcn components stay for behaviour (popover, tooltip, switch); these are
// for the look the prototype fixed.

// .card: 18px 20px padding, 12px between its parts
export const CARD = 'flex flex-col gap-3 rounded-xl border bg-card px-5 py-[18px]'
// .card.fit-low: closed jobs and the ones I skipped recede
export const CARD_LOW = 'border-mute-line bg-mute-bg'

// .pill and its tones
export const PILL =
  'inline-flex items-center gap-1 rounded-full px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap'
export const PILL_TONE = {
  plain: 'bg-muted text-muted-foreground',
  ok: 'bg-ok-bg text-ok',
  warn: 'bg-warn-bg text-warn',
  bad: 'bg-bad-bg text-bad',
  acc: 'bg-accent text-primary',
} as const
export type Tone = keyof typeof PILL_TONE

// .btn, .btn.sm, .btn.primary (also .btn.on: a toggle that is on)
const BTN_BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-[9px] border whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50'
export const BTN = `${BTN_BASE} px-3.5 py-[7px] text-[13.5px]`
export const BTN_SM = `${BTN_BASE} px-2.5 py-[5px] text-[12.5px]`
export const BTN_PLAIN = 'border-border bg-card text-foreground enabled:hover:border-faint'
export const BTN_PRIMARY = 'border-primary bg-primary text-primary-foreground'

// .linkbtn
export const LINK_BTN = 'text-[12.5px] font-medium text-primary hover:underline disabled:opacity-50'

// .seg2: a segmented switch; the picked segment is raised on the surface
export const SEG = 'inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] bg-muted p-[3px]'
export const SEG_ITEM = 'rounded-[7px] px-3 py-[5px] text-[13.5px] whitespace-nowrap text-muted-foreground'
export const SEG_ON = 'bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(20,30,20,.06)]'
