// Trend für Aussage-Titel: Median der letzten k Werte gegen den Median der k Werte davor (Client und Server)
type Values = ReadonlyArray<number | null | undefined>;

const valid = (v: Values): number[] => v.filter((x): x is number => x != null && !Number.isNaN(x));

const median = (v: Values): number | null => { const a = valid(v).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };

export interface Trend {
  last: number;
  prev: number;
  delta: number;
  rel: number | null;
  n: number;
}

export function trend(values: Values, k = 6): Trend | null {
  const v = valid(values);
  if (v.length < 4) return null;
  const n = Math.min(k, Math.floor(v.length / 2));
  const last = median(v.slice(-n))!, prev = median(v.slice(-2 * n, -n))!;
  return { last, prev, delta: last - prev, rel: prev ? last / prev - 1 : null, n };
}

export { median };
