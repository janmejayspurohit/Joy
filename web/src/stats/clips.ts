/** Something that was copied. `text` is its beginning, and empty for a picture. */
export type Clip = { id: number; at: number; text: string; picture?: { width: number; height: number; png: string } };

const MINUTE_MS = 60_000;
// A match further right than this could be out of sight.
const MATCH_IN_SIGHT = 30;

export function age(ms: number): string {
  const minutes = Math.floor(ms / MINUTE_MS);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

export function title({ text, picture }: Clip): string {
  return picture ? `Picture, ${picture.width} × ${picture.height}` : text;
}

/** The line to show for a clip, cut into what is before, in and after the match. Undefined if nothing matches. */
export function find(text: string, wanted: string): { before: string; match: string; after: string; more: number } | undefined {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const places = lines.map((line) => line.toLowerCase().indexOf(wanted.toLowerCase()));
  const index = places.findIndex((place) => place >= 0);
  if (index < 0) return undefined;
  const line = lines[index], from = places[index], to = from + wanted.length;
  return { before: from > MATCH_IN_SIGHT ? `…${line.slice(from - 10, from)}` : line.slice(0, from), match: line.slice(from, to), after: line.slice(to), more: lines.length - 1 };
}
