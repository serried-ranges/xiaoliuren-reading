import { addDownload, downloadsEnabled } from '../../_shared/apk-downloads.js';

const APK_PATH = /^\/app\/android\/jiheng-\d+\.\d+\.\d+-debug\.apk$/;
const APK_TYPE = 'application/vnd.android.package-archive';

export async function onRequestGet(context) {
    const { request, env } = context;
    const response = await context.next();
    if (response.status === 200 && response.headers.get('Content-Type')?.split(';')[0] === APK_TYPE &&
        APK_PATH.test(new URL(request.url).pathname) && !request.headers.has('Range') &&
        !/prefetch|prerender/i.test(`${request.headers.get('Sec-Purpose')} ${request.headers.get('Purpose')}`) &&
        downloadsEnabled(context)) {
        context.waitUntil(addDownload(env.QUOTA_DB).catch(() => console.error('apk_download_count_write_failed')));
    }
    return response;
}
