import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

/** library-spec §12: every attribute the code reads must appear in docs/attributes.md. */
it('docs/attributes.md covers every attribute in the source', () => {
  const src = resolve(process.cwd(), 'src');
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) =>
    f.endsWith('.ts'),
  );
  const used = new Set<string>();
  for (const file of files) {
    const code = readFileSync(resolve(src, file), 'utf8');
    for (const [name] of code.matchAll(/\bwfl-[a-z]+(?:-[a-z]+)*/g)) used.add(name);
  }
  // Not attributes: generated ids of unkeyed cards, comment markers.
  for (const name of ['wfl-card', 'wfl-tags']) used.delete(name);

  const docs = readFileSync(resolve(process.cwd(), 'docs/attributes.md'), 'utf8');
  const missing = [...used].filter((name) => !new RegExp(`\\b${name}(?![a-z-])`).test(docs));
  expect(used.size).toBeGreaterThan(50);
  expect(missing).toEqual([]);
});
