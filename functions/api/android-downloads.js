import { downloadsEnabled, readDownloads } from '../_shared/apk-downloads.js';

export async function onRequestGet(context) {
    const unavailable = () => Response.json({ available: false }, {
        status: 503, headers: { 'Cache-Control': 'no-store' },
    });
    if (!downloadsEnabled(context)) return unavailable();
    try {
        return Response.json(await readDownloads(context.env.QUOTA_DB), {
            headers: { 'Cache-Control': 'public, max-age=60' },
        });
    } catch {
        return unavailable();
    }
}
