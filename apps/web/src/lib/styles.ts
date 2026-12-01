// The prototype's shared building blocks (careeroops-proto.html), as class
// strings, so every page draws a card, a pill or a button the same way.
// shadcn components stay for behaviour (popover, tooltip, switch); these are
// for the look the prototype fixed.

// .card: radius 12px (--radius), 18px 20px padding, 12px between its parts
export const CARD = 'flex flex-col gap-3 rounded-lg border bg-card px-5 py-[18px]'
// .card.fit-low: closed jobs and the ones I skipped recede. White like any
// card (a grey one melted into the page), faded until hovered; no dashed
// edge, which reads as a place to drop a file
export const CARD_LOW = 'bg-card opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100'

// A quiet icon button: an action on a row, shown without a frame
export const ICON_BTN = 'grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground'

// Anything the AI does or says has one look, so it is recognised at once:
// violet. AI_BTN for an action that calls the model (Read with AI, Assess),
// AI_CARD for a section the AI wrote (How you fit, What the job asks for)
export const AI_BTN = 'border-ai-line bg-ai-bg font-semibold text-ai hover:border-ai'
export const AI_CARD = 'border-ai-line bg-linear-to-b from-ai-bg to-card to-[140px]'

// .chip: a skill or a country, quieter than a pill
export const CHIP =
  'inline-flex items-center gap-1 rounded-full bg-muted px-[9px] py-0.5 text-[12.5px] whitespace-nowrap text-muted-foreground'

// .pill
export const PILL =
  'inline-flex items-center gap-1 rounded-full px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap'

// .btn and .btn.sm for hand-built buttons (toggles, popover footers). The
// shadcn Button is restyled to the same look; use it for ordinary buttons.
const BTN_BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-[9px] border whitespace-nowrap no-underline transition-colors disabled:cursor-not-allowed disabled:opacity-50'
export const BTN = `${BTN_BASE} px-3.5 py-[7px] text-[13.5px]`
export const BTN_SM = `${BTN_BASE} px-2.5 py-[5px] text-[12.5px]`
// .btn plain, and .btn.primary / .btn.on (a toggle that is on)
export const BTN_PLAIN = 'border-border bg-card text-foreground hover:border-faint'
export const BTN_ON = 'border-primary bg-primary text-primary-foreground'

// .search, .field input and textarea
export const INPUT =
  // font-normal: a field inside a bold <label> would otherwise type (and show
  // its placeholder) in bold
  'rounded-[9px] border bg-card px-3 py-2 text-sm font-normal text-foreground placeholder:text-faint'

// .field select: INPUT with the prototype's chevron (select-field in
// index.css)
export const SELECT = `${INPUT} select-field pr-9`

// .linkbtn
// min-h-6: a 24px target, however small the text
export const LINK_BTN = 'inline-flex min-h-6 items-center text-[12.5px] font-medium text-primary disabled:opacity-50'

// Tabs: a row of words over a line, the picked one underlined. Used to
// show one part of a list (facts by kind, suggestions, check results); the
// grey segmented switch it replaces read as a multi-select
// The base line is an inset shadow, not a border the tabs overlap with a
// -1px margin: that 1px spilled out of the scroll box and gave every tab
// row a scrollbar. Many tabs still scroll sideways, without a bar
export const SEG =
  'flex max-w-full gap-5 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--border)] [scrollbar-width:none]'
export const SEG_ITEM =
  'shrink-0 border-b-2 border-transparent px-0.5 pt-0.5 pb-2 text-[13.5px] whitespace-nowrap text-muted-foreground hover:text-foreground'
export const SEG_ON = 'border-primary font-semibold text-foreground'

// .main's side padding; a full-bleed strip (.fsticky) pulls out by the same
// amount and pads back in, so the main area and the strip stay in step
export const MAIN_PAD_X = 'px-[max(16px,min(36px,4vw))]'
export const MAIN_BLEED_X = '-mx-[max(16px,min(36px,4vw))]'

// .nav a: a row of the sidebar menu, 8px 10px, an icon 10px from its label.
// Collapsed to the rail it keeps its size; the rail clips it to the icon
export const SIDE_ROW =
  // Collapsed, a row keeps its size and padding and just gets narrower with
  // the sidebar: the label is clipped (no ellipsis) instead of the row
  // snapping to a 35px square, so nothing jumps while the width animates
  'h-auto gap-2.5 rounded-[8px] px-2.5 py-2 leading-normal [&_svg]:size-[17px] group-data-[collapsible=icon]:h-auto! group-data-[collapsible=icon]:w-full! group-data-[collapsible=icon]:px-2.5! group-data-[collapsible=icon]:py-2! [&>span:last-child]:text-clip [&_span]:whitespace-nowrap'
// .navtoggle: the quieter rows at the foot of the sidebar (status, theme, Collapse)
export const SIDE_FOOT_ROW = `${SIDE_ROW} text-[13px] text-faint hover:bg-muted hover:text-foreground data-open:hover:bg-muted data-open:hover:text-foreground`
// The prototype draws its icons with a 1.8 stroke
export const ICON_STROKE = 1.8
