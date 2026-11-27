// The prototype's shared building blocks (careeroops-proto.html), as class
// strings, so every page draws a card, a pill or a button the same way.
// shadcn components stay for behaviour (popover, tooltip, switch); these are
// for the look the prototype fixed.

// .card: radius 12px (--radius), 18px 20px padding, 12px between its parts
export const CARD = 'flex flex-col gap-3 rounded-lg border bg-card px-5 py-[18px]'
// .card.fit-low: closed jobs and the ones I skipped recede
export const CARD_LOW = 'border-mute-line bg-mute-bg'

// .chip: a skill or a country, quieter than a pill
export const CHIP =
  'inline-flex items-center gap-1 rounded-full bg-muted px-[9px] py-0.5 text-[12.5px] whitespace-nowrap text-muted-foreground'

// .pill
export const PILL =
  'inline-flex items-center gap-1 rounded-full px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap'

// .btn and .btn.sm for hand-built buttons (toggles, popover footers). The
// shadcn Button is restyled to the same look; use it for ordinary buttons.
const BTN_BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-[9px] border whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50'
export const BTN = `${BTN_BASE} px-3.5 py-[7px] text-[13.5px]`
export const BTN_SM = `${BTN_BASE} px-2.5 py-[5px] text-[12.5px]`
// .btn plain, and .btn.primary / .btn.on (a toggle that is on)
export const BTN_PLAIN = 'border-border bg-card text-foreground enabled:hover:border-faint'
export const BTN_ON = 'border-primary bg-primary text-primary-foreground'

// .search, .field input and textarea
export const INPUT =
  'rounded-[9px] border bg-card px-3 py-2 text-sm text-foreground outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

// .field select: INPUT with the prototype's chevron (select-field in
// index.css)
export const SELECT = `${INPUT} select-field pr-9`

// .linkbtn
export const LINK_BTN = 'text-[12.5px] font-medium text-primary hover:underline disabled:opacity-50'

// .seg2: a segmented switch; the picked segment is raised on the surface
export const SEG = 'inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] bg-muted p-[3px]'
export const SEG_ITEM = 'rounded-[7px] px-3 py-[5px] text-[13.5px] whitespace-nowrap text-muted-foreground'
export const SEG_ON = 'bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(20,30,20,.06)]'
