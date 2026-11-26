// React 19 lifts a <title> rendered anywhere into <head>, so each page names its tab
export function PageTitle({ title }: { title: string }) {
  return (
    <>
      <title>{`${title} · CareerOops`}</title>
      <h1 className="text-3xl">{title}</h1>
    </>
  )
}