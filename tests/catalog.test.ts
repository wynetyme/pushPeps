import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('the supplied catalog imports once with verified images and no invented stock counts', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table public.products (
      id uuid primary key default gen_random_uuid(),
      sku text not null unique,
      name text not null,
      variant text not null,
      notes text not null default '',
      availability text not null default 'unknown'
    );`);
    const sql = await readFile(
      new URL('../supabase/migrations/202612080002_catalog.sql', import.meta.url),
      'utf8',
    );
    await db.exec(sql);
    await db.exec(sql);
    const { rows } = await db.query<{
      count: number;
      images: number;
      unknown: number;
    }>(`select count(*)::int as count,
      count(image_url)::int as images,
      count(*) filter (where availability = 'unknown')::int as unknown
      from public.products`);
    assert.deepEqual(rows[0], { count: 59, images: 7, unknown: 59 });
    const paired = await db.query<{ name: string; variant: string }>(
      "select name, variant from public.products where sku in ('VR-GLP1SM-5-10','VR-GLP2TZ-20-30','VR-DSIP-5-10') order by sku",
    );
    assert.equal(paired.rows.length, 3);
  } finally {
    await db.close();
  }
});
