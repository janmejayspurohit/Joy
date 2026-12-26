import { useEffect, useId, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { City } from '../client.ts';

const SEARCH_DELAY_MS = 250;
const MIN_LETTERS = 2;
const ZONE_CITY = Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').at(-1)?.replaceAll('_', ' ');

const label = (city: City | null): string => city?.name ?? `${ZONE_CITY} (from your time zone)`;

export function CityPicker({ city, choose }: { city: City | null; choose: (city: City | null) => void }): ReactElement {
  // The list is open while there is a query, even an empty one.
  const [query, setQuery] = useState<string>();
  const [found, setFound] = useState<City[] | 'searching' | 'failed'>([]);
  const [active, setActive] = useState(0);
  const id = useId();
  const name = query?.trim() ?? '';
  const searching = name.length >= MIN_LETTERS;

  useEffect(function search() {
    setActive(0);
    if (!searching) return;
    let current = true;
    setFound('searching');
    const timer = window.setTimeout(async function ask() {
      const next = await window.joy?.searchCities?.(name).catch(() => undefined);
      if (current) setFound(next ?? 'failed');
    }, SEARCH_DELAY_MS);
    return () => { current = false; window.clearTimeout(timer); };
  }, [name, searching]);

  const results = typeof found === 'string' ? [] : found;
  const options = searching ? results : [null];
  let note: string | undefined;
  if (!searching) note = 'Type a city’s current name, such as Bengaluru.';
  else if (found === 'searching') note = 'Searching…';
  else if (found === 'failed') note = 'Could not search. Check your connection.';
  else if (!results.length) note = 'No city found. Try its current name: Bengaluru, not Bangalore.';

  function pick(option: City | null): void {
    choose(option);
    setQuery(undefined);
  }
  function onKeyDown(event: KeyboardEvent): void {
    if (query === undefined) {
      if (event.key === 'ArrowDown' || event.key === 'Enter') { event.preventDefault(); setQuery(''); }
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && options.length) setActive((active + step + options.length) % options.length);
    else if (event.key === 'Enter' && active < options.length) pick(options[active]);
    else if (event.key === 'Escape') setQuery(undefined);
    else return;
    event.preventDefault();
  }

  return (
    <div className="city-picker">
      <label htmlFor={`${id}-input`}>City</label>
      <input id={`${id}-input`} role="combobox" aria-expanded={query !== undefined} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={query !== undefined && options.length ? `${id}-${active}` : undefined}
        autoComplete="off" spellCheck={false} maxLength={100} placeholder={label(city)} value={query ?? label(city)}
        onClick={() => setQuery(query ?? '')} onChange={(event) => setQuery(event.target.value)} onBlur={() => setQuery(undefined)} onKeyDown={onKeyDown} />
      {query !== undefined && (
        <ul className="city-list" id={`${id}-list`} role="listbox" aria-label="Cities" onMouseDown={(event) => event.preventDefault()}>
          {options.map((option, index) => (
            <li key={option ? `${option.latitude},${option.longitude}` : 'zone'} id={`${id}-${index}`} role="option" aria-selected={index === active}
              onMouseEnter={() => setActive(index)} onClick={() => pick(option)}>{label(option)}</li>
          ))}
          {note && <li className="muted" role="presentation">{note}</li>}
        </ul>
      )}
    </div>
  );
}
