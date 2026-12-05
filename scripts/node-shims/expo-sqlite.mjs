// In-memory stand-in for expo-sqlite on Node (node:sqlite), so the real database code can be tested.
import { DatabaseSync } from 'node:sqlite';
export async function openDatabaseAsync() {
  const db = new DatabaseSync(':memory:');
  const norm = (a) => (a.length === 1 && Array.isArray(a[0]) ? a[0] : a);
  return {
    async execAsync(sql) { db.exec(sql); },
    async getFirstAsync(sql, ...a) { return db.prepare(sql).get(...norm(a)) ?? null; },
    async getAllAsync(sql, ...a) { return db.prepare(sql).all(...norm(a)); },
    async runAsync(sql, ...a) { const r = db.prepare(sql).run(...norm(a)); return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) }; },
    async withTransactionAsync(fn) { db.exec('BEGIN'); try { await fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}
