const CREATE_TOTALS = `CREATE TABLE IF NOT EXISTS apk_download_totals (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    download_count INTEGER NOT NULL CHECK (download_count >= 0),
    since_day TEXT NOT NULL
)`;

const ADD_DOWNLOAD = `INSERT INTO apk_download_totals (id, download_count, since_day) VALUES (1, 1, ?)
    ON CONFLICT (id) DO UPDATE SET download_count = download_count + 1,
        since_day = MIN(since_day, excluded.since_day)`;

function missingTable(error) {
    return /\bno such table: (?:main\.)?apk_download_totals\b/i.test(String(error?.message));
}

export function downloadsEnabled(context) {
    const { env, request } = context;
    const host = new URL(request.url).hostname;
    return env.APK_DOWNLOAD_STATS_ENABLED !== 'false' && env.QUOTA_DB &&
        (host === 'x6ren.cn' || host === 'www.x6ren.cn' || env.APK_DOWNLOAD_STATS_PREVIEW === 'true');
}

export async function addDownload(db) {
    const day = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    try {
        await db.prepare(ADD_DOWNLOAD).bind(day).run();
    } catch (error) {
        if (!missingTable(error)) throw error;
        await db.prepare(CREATE_TOTALS).run();
        await db.prepare(ADD_DOWNLOAD).bind(day).run();
    }
}

export async function readDownloads(db) {
    try {
        const row = await db.prepare('SELECT download_count, since_day FROM apk_download_totals WHERE id = 1').first();
        return { count: row?.download_count ?? 0, since: row?.since_day ?? null };
    } catch (error) {
        if (missingTable(error)) return { count: 0, since: null };
        throw error;
    }
}
