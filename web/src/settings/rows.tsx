import { useId, type ReactElement, type ReactNode } from 'react';

export function Card({ title, children }: { title?: string; children: ReactNode }): ReactElement {
  const id = useId();
  return <section aria-labelledby={title ? id : undefined}>
    {title && <h3 id={id}>{title}</h3>}
    <div className="setting-card">{children}</div>
  </section>;
}

/** A name on the left, and what sets it on the right. */
export function Row({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }): ReactElement {
  return <div className="setting-row"><div><span>{title}</span>{note && <small>{note}</small>}</div>{children}</div>;
}

type Option<T> = { value: T; label: string; look?: ReactNode };

/** One of a few. `kind` says how the options look. */
export function Choice<T extends string | number | boolean>({ name, kind, options, chosen, choose }: {
  name: string; kind: 'segments' | 'themes' | 'accents' | 'icons'; options: Option<T>[]; chosen: T; choose: (value: T) => void;
}): ReactElement {
  const group = useId();
  return <div className="choice" data-kind={kind} role="radiogroup" aria-label={name}>
    {options.map(({ value, label, look }) => <label key={String(value)} title={kind === 'segments' ? undefined : label}>
      <input type="radio" name={group} checked={chosen === value} onChange={() => choose(value)} />
      {look}<span className={kind === 'accents' || kind === 'icons' ? 'sr-only' : undefined}>{label}</span>
    </label>)}
  </div>;
}

export function Status({ good, children }: { good: boolean; children: ReactNode }): ReactElement {
  return <span className="setting-status" data-good={good ? '' : undefined}>{children}</span>;
}
