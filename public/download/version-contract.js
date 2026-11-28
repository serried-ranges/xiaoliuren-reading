// 公开契约唯一源；发布脚本原样复制到下载页，不含私钥或设备资料。
export const RELEASE_POLICY = Object.freeze({
    manifestUrl: 'https://x6ren.cn/app/android/latest.json',
    downloadPage: 'https://x6ren.cn/download/',
    packageId: 'cn.x6ren.jiheng.debug', channel: 'preview',
    signingCertificateSha256: '4ea2181155bafe6134f7462e8607c6e13a6f9393be7ab1575ca078f52f3bdc6c',
});
export const MAX_APK_BYTES = 25 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 16 * 1024;

export function describeMinimumAndroid(minSdk) {
    return minSdk === 24 ? 'Android 7.0 及以上' : `Android API ${minSdk} 及以上`;
}

export function validateReleaseManifest(value) {
    const fail = () => { throw new Error('版本信息无效，请稍后从官方下载页查看'); };
    if (!value || Array.isArray(value) || value.schemaVersion !== 1 || value.channel !== RELEASE_POLICY.channel || value.packageId !== RELEASE_POLICY.packageId) return fail();
    if (typeof value.version !== 'string' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value.version) || !Number.isSafeInteger(value.versionCode) || value.versionCode < 1 || value.versionCode > 2100000000) return fail();
    if (value.apkFile !== `jiheng-${value.version}-debug.apk` || !Number.isSafeInteger(value.bytes) || value.bytes < 1 || value.bytes > MAX_APK_BYTES) return fail();
    if (typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.sha256) || value.signingCertificateSha256 !== RELEASE_POLICY.signingCertificateSha256) return fail();
    if (!Number.isSafeInteger(value.minSdk) || value.minSdk < 24 || value.minSdk > 999 || typeof value.publishedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value.publishedAt) || !Number.isFinite(Date.parse(value.publishedAt))) return fail();
    if (!Array.isArray(value.notes) || value.notes.length > 8 || value.notes.some(note => typeof note !== 'string' || note.length > 160)) return fail();
    // 返回新对象，不透传下载URL/HTML等未知字段。
    return { schemaVersion: 1, channel: value.channel, packageId: value.packageId, version: value.version,
        versionCode: value.versionCode, apkFile: value.apkFile, bytes: value.bytes, sha256: value.sha256,
        signingCertificateSha256: value.signingCertificateSha256, minSdk: value.minSdk,
        publishedAt: value.publishedAt, notes: [...value.notes] };
}

export function newerRelease(manifest, installed) {
    if (installed?.id !== RELEASE_POLICY.packageId || !/^\d+$/.test(String(installed.build || ''))) throw new Error('无法确认当前App版本');
    const code = Number(installed.build);
    if (!Number.isSafeInteger(code) || code < 1) throw new Error('无法确认当前App版本');
    return manifest.versionCode > code;
}

export async function readReleaseResponse(response) {
    if (!response.ok || !/application\/(?:[\w.+-]+\+)?json(?:;|$)/i.test(response.headers.get('content-type') || '')) {
        await response.body?.cancel(); throw new Error('版本服务暂不可用');
    }
    if (Number(response.headers.get('content-length')) > MAX_MANIFEST_BYTES) { await response.body?.cancel(); throw new Error('版本信息过大'); }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('版本信息为空');
    try {
        const data = new Uint8Array(MAX_MANIFEST_BYTES);
        let length = 0;
        while (true) {
            const { value, done } = await reader.read(); if (done) break;
            if (length + value.byteLength > data.byteLength) { await reader.cancel(); throw new Error('版本信息过大'); }
            data.set(value, length);
            length += value.byteLength;
        }
        return validateReleaseManifest(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, length))));
    } finally { reader.releaseLock(); }
}
