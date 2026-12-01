import { expect, it } from 'vitest';
import type { Item } from '../../src/data/source';
import { createEngine } from '../../src/engine';
import { emptyState, type FilterDef } from '../../src/engine/types';

const COUNT = 2000;
const BUDGET_MS = 16; // library-spec §10

const items: Item[] = Array.from({ length: COUNT }, (_, i) => ({
  id: `item-${i}`,
  name: `Product number ${i} with a fairly long name`,
  description: `Some descriptive text for item ${i}, color ${i % 12}, size ${i % 7}`.repeat(2),
  category: `category-${i % 20}`,
  tags: [`tag-${i % 30}`, `tag-${(i * 7) % 30}`, `tag-${(i * 13) % 30}`],
  price: (i * 37) % 1000,
}));

const filters: FilterDef[] = [
  { key: 'category', field: 'category', op: 'eq', match: 'any' },
  { key: 'tags', field: 'tags', op: 'eq', match: 'all' },
];

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

it(`filter + sort + 50 facet counts on ${COUNT} items stays under ${BUDGET_MS} ms`, () => {
  const buildStart = performance.now();
  const engine = createEngine(items, { filters, searchFields: ['name', 'description'] });
  const build = performance.now() - buildStart;

  const times: number[] = [];
  for (let run = 0; run < 60; run++) {
    const state = {
      ...emptyState(),
      values: { category: [`category-${run % 20}`, 'category-3'], tags: [`tag-${run % 30}`] },
      ranges: { price: { min: '10', max: '900' } },
      search: run % 2 ? 'product' : '',
      sort: run % 3 ? 'price:desc' : 'name:asc',
    };
    const start = performance.now();
    const { count } = engine.query(state);
    for (let i = 0; i < 20; i++) count('category', `category-${i}`);
    for (let i = 0; i < 30; i++) count('tags', `tag-${i}`);
    times.push(performance.now() - start);
  }

  const result = median(times);
  console.log(
    `index build ${build.toFixed(2)} ms, filter change: first ${times[0]?.toFixed(2)} ms, ` +
      `median ${result.toFixed(2)} ms, max ${Math.max(...times).toFixed(2)} ms`,
  );
  expect(result).toBeLessThan(BUDGET_MS);
});
