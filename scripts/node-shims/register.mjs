// Lets Node run the app's TypeScript modules for tests: expo-sqlite becomes an in-memory
// node:sqlite database, and extensionless relative imports find their .ts / .tsx file.
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const shim = new URL('./expo-sqlite.mjs', import.meta.url).href;

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'expo-sqlite') return { url: shim, shortCircuit: true };
    if (spec.startsWith('.') && ctx.parentURL?.startsWith('file:') && !/\.\w+$/.test(spec)) {
      const base = new URL(spec, ctx.parentURL).href;
      for (const ext of ['.ts', '.tsx', '/index.ts']) {
        const u = new URL(base + ext);
        if (existsSync(fileURLToPath(u))) return { url: u.href, shortCircuit: true };
      }
    }
    return next(spec, ctx);
  },
});
