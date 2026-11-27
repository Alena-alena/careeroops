// React 19 lifts a <title> rendered anywhere into <head>, so each page names its tab
export function PageTitle({ title }: { title: string }) {
  return (
    <>
      <title>{`${title} · CareerOops`}</title>
      {/* The prototype's h1: 28px, line height 1.15 */}
      <h1 className="text-[28px] leading-[1.15]">{title}</h1>
    </>
  )
}