// Trend für Aussage-Titel: Median der letzten k Werte gegen den Median der k Werte davor (Client und Server)
const median = (v) => { const a = v.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };

export function trend(values, k = 6) {
  const v = values.filter((x) => x != null && !Number.isNaN(x));
  if (v.length < 4) return null;
  const n = Math.min(k, Math.floor(v.length / 2));
  const last = median(v.slice(-n)), prev = median(v.slice(-2 * n, -n));
  return { last, prev, delta: last - prev, rel: prev ? last / prev - 1 : null, n };
}

export { median };
