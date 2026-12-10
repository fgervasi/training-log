// Aufruf: pnpm run sync:notion   (liest .env)
import { syncNotion } from '../src/lib/server/notion';

try {
  const s = await syncNotion();
  console.log('\nFertig:', Object.entries(s).map(([k, n]) => `${k} ${n}`).join(', '));
} catch (e) {
  const err = e as { body?: string; message?: string; code?: string };
  console.error('Notion-Sync fehlgeschlagen:', err.body || err.message);
  if (err.code === 'object_not_found') console.error('Ist die Datenbank in Notion mit der Integration verbunden? (··· → Connections)');
  process.exit(1);
}
