import { describeMinimumAndroid, readReleaseResponse } from './version-contract.js';
const status = document.getElementById('downloadStatus');
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 6000);
const abortOnHide = () => controller.abort();
window.addEventListener('pagehide', abortOnHide, { once: true });
try {
    if (!/^https?:$/.test(location.protocol)) throw new Error('local-file');
    const response = await fetch(new URL('../app/android/latest.json', document.baseURI), { signal: controller.signal, credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer' });
    const release = await readReleaseResponse(response);
    document.getElementById('apkVersion').textContent = release.version;
    document.getElementById('apkSize').textContent = `${(release.bytes / 1024 / 1024).toFixed(2)} MiB`;
    const date = document.getElementById('apkDate');
    date.dateTime = release.publishedAt.slice(0,10);
    date.textContent = date.dateTime;
    const minimum = document.getElementById('apkMinSdk');
    if (minimum) minimum.textContent = describeMinimumAndroid(release.minSdk);
    document.getElementById('apkSha').textContent = release.sha256;
    const download = document.getElementById('apkDownload');
    download.href = new URL('../app/android/' + release.apkFile, document.baseURI).href;
    download.download = release.apkFile;
    document.getElementById('apkChecksum').href = new URL('../app/android/' + release.apkFile + '.sha256', document.baseURI).href;
    const notes = document.getElementById('apkNotes'); notes.replaceChildren();
    for (const note of release.notes) { const li = document.createElement('li'); li.textContent = note; notes.append(li); }
    status.textContent = '已核对当前版本信息。';
} catch { status.textContent = '暂未取得最新版本信息，下方安装说明及页面已列出的下载信息仍可查看。'; }
finally { clearTimeout(timeout); window.removeEventListener('pagehide', abortOnHide); }
