import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { onRequestGet as serveApk } from '../functions/app/android/[file].js';
import { onRequestGet as serveCount } from '../functions/api/android-downloads.js';

const base = 'https://x6ren.cn';
const path = '/app/android/jiheng-1.0.0-debug.apk';
const apkType = 'application/vnd.android.package-archive';

function fixture(t) {
    const sqlite = new DatabaseSync(':memory:');
    t.after(() => sqlite.close());
    sqlite.exec(readFileSync(new URL('../quota/schema.sql', import.meta.url), 'utf8'));
    const db = {
        prepare(sql) {
            let parameters = [];
            return {
                bind(...values) { parameters = values; return this; },
                async run() { return sqlite.prepare(sql).run(...parameters); },
                async first() { return sqlite.prepare(sql).get(...parameters); },
            };
        },
    };
    const env = { QUOTA_DB: db };
    const count = async () => {
        const result = await serveCount({ request: new Request(`${base}/api/android-downloads`), env });
        assert.equal(result.status, 200);
        return result.json();
    };
    return { sqlite, env, count };
}

async function simulateDownload(env, {
    url = `${base}${path}`, requestHeaders, status = 200, type = apkType,
} = {}) {
    const original = new Response(status === 304 ? null : 'apk-test-bytes', {
        status, headers: { 'Content-Type': type, 'Content-Disposition': 'attachment', 'Cache-Control': 'immutable' },
    });
    const pending = [];
    const response = await serveApk({
        request: new Request(url, { headers: requestHeaders }), env,
        next: () => original, waitUntil: promise => pending.push(promise),
    });
    assert.equal(response, original);
    return pending;
}

test('creates only the dedicated row on first qualifying downloads and counts concurrent requests', async t => {
    const { sqlite, env, count } = fixture(t);
    const quota = () => sqlite.prepare('SELECT COUNT(*) AS rows FROM quota_counters').get().rows;
    assert.deepEqual(await count(), { count: 0, since: null });
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS rows FROM sqlite_schema WHERE name = 'apk_download_totals'").get().rows, 0);
    const writes = (await Promise.all(Array.from({ length: 20 }, () => simulateDownload(env)))).flat();
    assert.equal(writes.length, 20);
    await Promise.all(writes);
    const summary = await count();
    assert.equal(summary.count, 20);
    assert.match(summary.since, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(quota(), 0);
    assert.deepEqual(Object.keys(summary).sort(), ['count', 'since']);
});

test('range, prefetch, conditional status, missing files, non-APK files and preview are excluded', async t => {
    const { env, count } = fixture(t);
    for (const input of [
        { requestHeaders: { Range: 'bytes=0-19' } }, { requestHeaders: { 'Sec-Purpose': 'prefetch' } },
        { requestHeaders: { Purpose: 'prefetch' } }, { status: 206 }, { status: 304 }, { status: 404 },
        { type: 'text/html' }, { url: `${base}${path}.sha256` },
        { url: `https://preview.pages.dev${path}` },
    ]) assert.equal((await simulateDownload(env, input)).length, 0);
    assert.equal((await simulateDownload({ ...env, APK_DOWNLOAD_STATS_ENABLED: 'false' })).length, 0);
    assert.equal((await simulateDownload({})).length, 0);
    assert.deepEqual(await count(), { count: 0, since: null });
});

test('a D1 error leaves the original APK response and returns no public counter', async t => {
    t.mock.method(console, 'error', () => {});
    const QUOTA_DB = { prepare() { throw new Error('mock outage'); } };
    await Promise.all(await simulateDownload({ QUOTA_DB }));
    const result = await serveCount({ request: new Request(`${base}/api/android-downloads`), env: { QUOTA_DB } });
    assert.equal(result.status, 503);
    assert.equal(result.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await result.json(), { available: false });
});
