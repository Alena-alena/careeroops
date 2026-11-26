import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { currentTheme, setTheme, type Theme } from '@/lib/theme';

const swatches = [
  ['bg-background', 'background'],
  ['bg-card', 'card'],
  ['bg-secondary', 'secondary'],
  ['bg-accent', 'accent'],
  ['bg-primary', 'primary'],
  ['bg-ok', 'ok'],
  ['bg-warn', 'warn'],
  ['bg-bad', 'bad'],
  ['bg-ai', 'ai'],
] as const;

export default function App() {
  const [theme, setThemeState] = useState<Theme>(currentTheme);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setThemeState(next);
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-3xl">CareerOops</h1>
        <Button variant="outline" onClick={toggleTheme}>
          {theme === 'dark' ? 'Light theme' : 'Dark theme'}
        </Button>
      </header>

      <section className="flex flex-col gap-3 rounded-xl border bg-card p-6">
        <h2 className="text-xl">Meadow tokens</h2>
        <p className="text-muted-foreground">
          Inter for text, Fraunces for headings,{' '}
          <code className="font-mono text-sm">JetBrains Mono</code> for code.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="rounded-md bg-ok-bg px-2 py-0.5 text-ok">Strong fit</span>
          <span className="rounded-md bg-warn-bg px-2 py-0.5 text-warn">Partial</span>
          <span className="rounded-md bg-bad-bg px-2 py-0.5 text-bad">Weak fit</span>
          <span className="rounded-md border border-ai-line bg-ai-bg px-2 py-0.5 text-ai">AI</span>
        </div>
      </section>

      <section className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {swatches.map(([cls, name]) => (
          <div key={name} className="flex flex-col gap-1 text-xs text-muted-foreground">
            <div className={`h-12 rounded-lg border ${cls}`} />
            {name}
          </div>
        ))}
      </section>
    </main>
  );
}
