import assert from 'node:assert/strict';
import { test as nodeTest } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import got from 'got';

import { fetchEcosystemDependents } from '../lib/ecosystems.js';
import { fetchJsonPages } from '../lib/json-helpers.js';

nodeTest('pagination reports the source page for each item', async () => {
  /** @type {number[]} */
  const pages = [];
  /**
   * @param {string | URL} url
   * @returns {{ json: () => Promise<string[]> }}
   */
  const client = url => ({
    json: () => {
      const page = Number(new URL(url).searchParams.get('page'));
      pages.push(page);
      return Promise.resolve(page === 3 ? ['a', 'b'] : ['c']);
    },
  });
  /** @type {unknown} */
  const fakeClient = client;

  const items = [];
  for await (const item of fetchJsonPages(/** @type {import('got').Got} */ (fakeClient), 'https://example.com', { pageStart: 3, perPage: 2 })) {
    items.push(item);
  }

  assert.deepEqual(items, [
    { item: 'a', page: 3 },
    { item: 'b', page: 3 },
    { item: 'c', page: 4 },
  ]);
  assert.deepEqual(pages, [3, 4]);
});

nodeTest('pagination propagates a failed page after yielding earlier items', async () => {
  /** @type {number[]} */
  const pages = [];
  /**
   * @param {string | URL} url
   * @returns {{ json: () => Promise<string[]> }}
   */
  const client = url => ({
    json: () => {
      const page = Number(new URL(url).searchParams.get('page'));
      pages.push(page);
      return page === 1 ? Promise.resolve(['saved']) : Promise.reject(new Error('rate limited'));
    },
  });
  /** @type {unknown} */
  const fakeClient = client;
  const iterator = fetchJsonPages(/** @type {import('got').Got} */ (fakeClient), 'https://example.com', { perPage: 1 });

  const first = await iterator.next();
  assert.deepEqual(first.value, { item: 'saved', page: 1 });
  await assert.rejects(iterator.next(), /rate limited/);
  assert.deepEqual(pages, [1, 2]);
});

nodeTest('resume skips metadata lookups and reports only delivered results', async context => {
  /** @type {string[]} */
  const lookups = [];
  /** @type {import('../lib/interface-types.d.ts').ProgressInfo[]} */
  const progress = [];
  const listing = [
    [{ name: 'saved', downloads: 1000, downloads_period: 'last-month' }, { name: 'slow', downloads: 1000, downloads_period: 'last-month' }],
    [{ name: 'fast', downloads: 1000, downloads_period: 'last-month' }, { name: 'filtered', downloads: 1, downloads_period: 'last-month' }],
    [],
  ];
  const client = Object.assign(
    /**
     * @param {string | URL} url
     * @returns {{ json: () => Promise<unknown> }}
     */
    url => ({
      json: async () => {
        const parsed = new URL(url);
        if (parsed.hostname === 'packages.ecosyste.ms') {
          return listing[Number(parsed.searchParams.get('page')) - 1];
        }
        const name = parsed.pathname.split('/')[1];
        assert.ok(name);
        lookups.push(name);
        if (name === 'slow') await delay(50);
        return { _id: name, name, dependencies: { target: '^1.0.0' } };
      },
    }),
    { extend: () => client }
  );
  context.mock.method(got, 'extend', /** @type {typeof got.extend} */ /** @type {unknown} */ () => client);

  const results = [];
  for await (const item of fetchEcosystemDependents('target', {
    perPage: 2,
    skipList: new Set(['saved']),
    onProgress: item => progress.push(item),
  })) {
    assert.equal(progress.length, results.length + 1);
    assert.equal(progress.at(-1)?.currentPackage, item.name);
    results.push(item.name);
  }

  assert.deepEqual(lookups.sort(), ['fast', 'slow']);
  assert.deepEqual(results, ['fast', 'slow']);
  assert.deepEqual(progress, [
    { page: 2, itemsProcessed: 1, currentPackage: 'fast' },
    { page: 1, itemsProcessed: 2, currentPackage: 'slow' },
  ]);
});
