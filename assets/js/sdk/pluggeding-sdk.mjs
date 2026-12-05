/**
 * @file pluggeding-sdk.mjs
 * @description Host side of the Pluggeding SDK for the portal: mounts a plugin in a sandboxed iframe (srcdoc) inside the slide panel, runs the handshake, enforces granted permissions, and bridges storage/audio/download RPCs.
 * @license The MIT License (MIT) - [https://github.com/Pluggeding/pluggeding.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
import MISH from '../lib/AwesomeIndexedDB.mjs';

const HANDSHAKE_TIMEOUT_MS = 10000;
const DB_NAME = 'pluggeding';
const STORES = [{ tbn: 'plugins' }, { tbn: 'preferences' }];
const instances = new Map();
const storage = MISH(DB_NAME, 1, false);
let dbConn = null;

async function getDb() {
    if (!dbConn) dbConn = await storage.open(STORES);
    return dbConn;
}

function randomToken(bytes = 24) {
    const values = new Uint8Array(bytes);
    crypto.getRandomValues(values);
    return btoa(String.fromCharCode(...values)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function baseUrl(manifest) {
    const source = manifest?.source || {};
    if (!source.host || /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(source.host)) {
        const path = String(source.path || '/').replace(/^\/+/, '');
        return new URL(path, window.location.href).href;
    }
    const protocol = source.protocol || 'https';
    return `${protocol}://${source.host}${source.path}`;
}

function isSameOriginBase(base) {
    return base.startsWith(`${window.location.origin}/`) || base === window.location.origin;
}

async function fetchText(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler o áudio gravado.'));
        reader.readAsDataURL(blob);
    });
}

function blobToText(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Falha ao ler o arquivo de texto.'));
        reader.readAsText(blob, 'UTF-8');
    });
}

const MAX_TEXT_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const TEXT_EXT_TO_MIME = {
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.markdown': 'text/markdown',
    '.json': 'application/json',
    '.csv': 'text/csv',
    '.xml': 'application/xml',
    '.html': 'text/html',
    '.htm': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript'
};
const ALLOWED_TEXT_EXTENSIONS = new Set(Object.keys(TEXT_EXT_TO_MIME));
const ALLOWED_TEXT_MIMES = new Set([
    'text/plain',
    'text/markdown',
    'text/x-markdown',
    'application/json',
    'text/json',
    'text/csv',
    'application/csv',
    'application/xml',
    'text/xml',
    'text/html',
    'text/css',
    'text/javascript',
    'application/javascript',
    'application/x-javascript'
]);
const MIME_TYPE_REGEX = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(\s*;\s*[a-z0-9-]+=(?:[a-z0-9._-]+|"[^"]*"))*$/i;

function isAllowedTextFile(file) {
    const rawMime = String(file?.type || '').split(';')[0].trim().toLowerCase();
    const extMatch = /\.([a-z0-9]+)$/i.exec(file?.name || '');
    const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
    if (
        rawMime.startsWith('image/') ||
        rawMime.startsWith('audio/') ||
        rawMime.startsWith('video/') ||
        rawMime === 'application/pdf' ||
        rawMime === 'application/zip' ||
        rawMime === 'application/x-zip-compressed'
    ) {
        return { ok: false, ext, mime: rawMime };
    }
    const ok = ALLOWED_TEXT_MIMES.has(rawMime) || (
        ALLOWED_TEXT_EXTENSIONS.has(ext) &&
        (!rawMime || rawMime.startsWith('text/') || rawMime === 'application/vnd.ms-excel')
    );
    return {
        ok,
        ext,
        mime: rawMime || TEXT_EXT_TO_MIME[ext] || 'text/plain'
    };
}

function sanitizeFilename(name, fallback = 'arquivo.txt') {
    const base = String(name || fallback).split(/[\\/]/).pop() || fallback;
    const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
    return cleaned || fallback;
}

function slot() {
    return document.getElementById('plugin-slot');
}

function showMessage(text) {
    const node = slot();
    if (!node) return;
    node.replaceChildren();
    const paragraph = document.createElement('p');
    paragraph.className = 'text-muted small p-3';
    paragraph.textContent = text;
    node.append(paragraph);
}

/**
 * Communication script placed inline in the srcdoc. It answers the handshake and
 * exposes window.pluggeding (post, storage, audio, download) for the plugin.
 */
const COMM_SCRIPT = `(() => {
    const NONCE = "__NONCE__";
    let nextRpc = 1;
    const pending = new Map();
    let activePort = null;

    function callRpc(action, payload = {}) {
        return new Promise((resolve, reject) => {
            if (!activePort) {
                reject(new Error("Canal Pluggeding indisponível."));
                return;
            }
            const id = "rpc-" + (nextRpc++);
            pending.set(id, { resolve, reject });
            activePort.postMessage({ type: "rpc", id, action, payload });
        });
    }

    window.parent.postMessage({ type: "pluggeding:hello", nonce: NONCE }, "*");
    window.addEventListener("message", event => {
        if (event.source !== window.parent || !event.data || event.data.type !== "pluggeding:port") return;
        const port = event.ports[0];
        if (!port) return;
        activePort = port;
        window.pluggeding = {
            initialized: false,
            granted: [],
            post: payload => port.postMessage({ type: "message", data: payload }),
            storage: {
                get: key => callRpc("storage:get", { key }),
                set: (key, value) => callRpc("storage:set", { key, value }),
                remove: key => callRpc("storage:remove", { key })
            },
            audio: {
                start: () => callRpc("audio:start"),
                stop: () => callRpc("audio:stop"),
                cancel: () => callRpc("audio:cancel")
            },
            files: {
                pickImage: () => callRpc("files:pick-image"),
                downloadImage: (filename, dataUrl) => callRpc("image:download", { filename, dataUrl }),
                pickText: () => callRpc("files:pick-text"),
                download: (filename, content, mimeType) => callRpc("files:download", { filename, content, mimeType })
            },
            download: (filename, dataUrl) => callRpc("audio:download", { filename, dataUrl })
        };
        port.onmessage = message => {
            const data = message.data || {};
            if (data.type === "init") {
                document.getElementById("pluggeding-mask")?.remove();
                const granted = data.granted || [];
                window.pluggeding.granted = granted;
                window.pluggeding.initialized = true;
                document.dispatchEvent(new CustomEvent("pluggeding:init", { detail: { granted } }));
            } else if (data.type === "permissions-updated") {
                const granted = data.granted || [];
                window.pluggeding.granted = granted;
                document.dispatchEvent(new CustomEvent("pluggeding:permissions-updated", { detail: { granted } }));
            } else if (data.type === "rpc-result") {
                const entry = pending.get(data.id);
                if (!entry) return;
                pending.delete(data.id);
                if (data.ok) entry.resolve(data.result);
                else entry.reject(new Error(data.error || "Operação negada."));
            }
        };
        port.postMessage({ type: "ready" });
    });
})();`;

function buildSrcdoc(manifest, instanceId, nonce, inlineAssets = null) {
    const base = baseUrl(manifest);
    const title = escapeHtml(manifest?.name || 'Plugin');
    const csp = `default-src 'none'; script-src 'nonce-${nonce}' ${base}; style-src 'nonce-${nonce}' ${base}; img-src ${base} data: blob:; font-src ${base}; media-src ${base} data: blob:; connect-src 'none'`;
    const styleTag = inlineAssets?.css !== undefined
        ? (inlineAssets.css ? `<style nonce="${nonce}">${inlineAssets.css.replace(/<\/style/gi, '<\\/style')}</style>` : '')
        : (manifest?.style ? `<link rel="stylesheet" href="${escapeHtml(base + manifest.style)}">` : '');
    const entryTag = inlineAssets?.js !== undefined
        ? `<script type="module" nonce="${nonce}">${inlineAssets.js.replace(/<\/script/gi, '<\\/script')}</script>`
        : `<script type="module" src="${escapeHtml(base + (manifest?.entry || 'index.mjs'))}"></script>`;

    return `<!DOCTYPE html>
<html lang="pt-BR">
    <head>
        <meta charset="UTF-8">
        <meta http-equiv="Content-Security-Policy" content="${csp}">
        <title>${title}</title>
        ${styleTag}
        <style nonce="${nonce}">html,body{margin:0;height:100%}#pluggeding-mask{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#fff;z-index:9999}.pg-spinner{width:28px;height:28px;border:3px solid #e9ecef;border-top-color:#01875f;border-radius:50%;animation:pg-spin .8s linear infinite}@keyframes pg-spin{to{transform:rotate(360deg)}}</style>
    </head>
    <body>
        <div id="pluggeding-mask"><div class="pg-spinner"></div></div>
        <div id="app-${instanceId}"></div>
        <script nonce="${nonce}">${COMM_SCRIPT.replace('__NONCE__', nonce)}</script>
        ${entryTag}
    </body>
</html>`;
}

function stopRecorderResources(instance) {
    if (!instance?.recording) return;
    const { recorder, stream } = instance.recording;
    try {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
    } catch (_) { /* ignore */ }
    try {
        stream?.getTracks().forEach(track => track.stop());
    } catch (_) { /* ignore */ }
    instance.recording = null;
}

function endInstance(id, reason) {
    const instance = instances.get(id);
    if (!instance) return;
    clearTimeout(instance.timer);
    stopRecorderResources(instance);
    instance.port?.close();
    instance.iframe.remove();
    instances.delete(id);
    if (reason) showMessage(reason);
}

function requirePermission(instance, perm) {
    if (!instance.granted.includes(perm)) {
        throw new Error(`Permissão "${perm}" não concedida.`);
    }
}

async function ensurePermission(instance, perm) {
    requirePermission(instance, perm);
    const conn = await getDb();
    const row = await conn.read({ tbn: 'plugins', tbk: instance.key, method: 'one' });
    if (row && (!Array.isArray(row.granted) || !row.granted.includes(perm))) {
        instance.granted = Array.isArray(row.granted) ? [...row.granted] : [];
        throw new Error(`Permissão "${perm}" não concedida.`);
    }
}

async function handleRpc(instance, action, payload = {}) {
    if (action === 'storage:get') {
        await ensurePermission(instance, 'storage:local');
        const conn = await getDb();
        const key = `plugin:${instance.key}:${String(payload.key || '')}`;
        const row = await conn.read({ tbn: 'preferences', tbk: key, method: 'one' });
        return row ? row.value : null;
    }

    if (action === 'storage:set') {
        await ensurePermission(instance, 'storage:local');
        const conn = await getDb();
        const key = `plugin:${instance.key}:${String(payload.key || '')}`;
        await conn.update([{ tbn: 'preferences', tbk: key, tbv: { key, value: payload.value } }]);
        return true;
    }

    if (action === 'storage:remove') {
        await ensurePermission(instance, 'storage:local');
        const conn = await getDb();
        const key = `plugin:${instance.key}:${String(payload.key || '')}`;
        await conn.delete([{ tbn: 'preferences', tbk: key }]);
        return true;
    }

    if (action === 'audio:start') {
        await ensurePermission(instance, 'audio:record');
        stopRecorderResources(instance);
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            throw new Error('Gravação de áudio não suportada neste navegador.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const chunks = [];
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = event => {
            if (event.data && event.data.size > 0) chunks.push(event.data);
        };
        const stoppedPromise = new Promise((resolve, reject) => {
            recorder.onstop = () => resolve();
            recorder.onerror = event => reject(event.error || new Error('Erro durante a gravação.'));
        });
        recorder.start();
        instance.recording = { recorder, stream, chunks, stoppedPromise, startedAt: Date.now() };
        return { startedAt: instance.recording.startedAt };
    }

    if (action === 'audio:stop') {
        await ensurePermission(instance, 'audio:record');
        const rec = instance.recording;
        if (!rec) throw new Error('Nenhuma gravação ativa.');
        const durationSec = Math.max(1, Math.round((Date.now() - rec.startedAt) / 1000));
        const mimeType = rec.recorder.mimeType || 'audio/webm';
        if (rec.recorder.state !== 'inactive') rec.recorder.stop();
        await rec.stoppedPromise;
        rec.stream.getTracks().forEach(track => track.stop());
        const blob = new Blob(rec.chunks, { type: mimeType });
        instance.recording = null;
        const dataUrl = await blobToDataUrl(blob);
        return { dataUrl, mimeType, durationSec };
    }

    if (action === 'audio:cancel') {
        await ensurePermission(instance, 'audio:record');
        stopRecorderResources(instance);
        return true;
    }

    if (action === 'audio:download') {
        await ensurePermission(instance, 'audio:download');
        const dataUrl = String(payload.dataUrl || '');
        if (!dataUrl.startsWith('data:audio/')) {
            throw new Error('Arquivo de áudio inválido para download.');
        }
        const filename = sanitizeFilename(payload.filename, 'nota-de-voz.webm');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        return true;
    }

    if (action === 'files:pick-image') {
        await ensurePermission(instance, 'files:image');
        const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
        return new Promise((resolve, reject) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/png,image/jpeg,image/webp';
            input.style.display = 'none';
            let settled = false;
            const cleanup = () => input.remove();

            input.addEventListener('cancel', () => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(null);
            });

            input.addEventListener('change', async () => {
                if (settled) return;
                settled = true;
                const file = input.files?.[0];
                cleanup();
                if (!file) {
                    resolve(null);
                    return;
                }
                if (!allowedTypes.has(file.type)) {
                    reject(new Error('Tipo de arquivo não aceito pelo SDK. Use PNG, JPEG ou WebP.'));
                    return;
                }
                if (file.size > 10 * 1024 * 1024) {
                    reject(new Error('Imagem excede o limite de 10 MB do SDK.'));
                    return;
                }
                try {
                    const dataUrl = await blobToDataUrl(file);
                    resolve({ name: file.name, type: file.type, size: file.size, dataUrl });
                } catch (err) {
                    reject(err);
                }
            });

            document.body.append(input);
            input.click();
        });
    }

    if (action === 'image:download') {
        await ensurePermission(instance, 'image:download');
        const dataUrl = String(payload.dataUrl || '');
        if (!dataUrl.startsWith('data:image/')) {
            throw new Error('Imagem inválida para download.');
        }
        const filename = sanitizeFilename(payload.filename, 'imagem-editada.png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        return true;
    }

    if (action === 'files:pick-text') {
        await ensurePermission(instance, 'files:text');
        return new Promise((resolve, reject) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.txt,.md,.markdown,.json,.csv,.xml,.html,.htm,.css,.js,.mjs,text/plain,text/markdown,application/json,text/csv,application/xml,text/xml,text/html,text/css,text/javascript,application/javascript';
            input.style.display = 'none';
            let settled = false;
            const cleanup = () => input.remove();

            input.addEventListener('cancel', () => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(null);
            });

            input.addEventListener('change', async () => {
                if (settled) return;
                settled = true;
                const file = input.files?.[0];
                cleanup();
                if (!file) {
                    resolve(null);
                    return;
                }
                const check = isAllowedTextFile(file);
                if (!check.ok) {
                    reject(new Error('Tipo de arquivo não aceito pelo SDK. Use TXT, MD, JSON, CSV, XML, HTML, CSS ou JS.'));
                    return;
                }
                if (file.size > MAX_TEXT_FILE_BYTES) {
                    reject(new Error('Arquivo excede o limite de 10 MB do SDK.'));
                    return;
                }
                try {
                    const content = await blobToText(file);
                    resolve({ name: file.name, type: check.mime, size: file.size, content });
                } catch (err) {
                    reject(err);
                }
            });

            document.body.append(input);
            input.click();
        });
    }

    if (action === 'files:download') {
        await ensurePermission(instance, 'files:download');
        const rawContent = payload.content;
        if (typeof rawContent !== 'string' && !(rawContent instanceof Uint8Array) && !(rawContent instanceof ArrayBuffer)) {
            throw new Error('Conteúdo inválido para exportação.');
        }
        const mimeType = payload.mimeType === undefined || payload.mimeType === null || String(payload.mimeType).trim() === ''
            ? 'text/plain;charset=utf-8'
            : String(payload.mimeType).trim();
        if (!MIME_TYPE_REGEX.test(mimeType)) {
            throw new Error('Tipo MIME inválido para exportação.');
        }
        const blob = new Blob([rawContent], { type: mimeType });
        if (blob.size > MAX_DOWNLOAD_BYTES) {
            throw new Error('Arquivo excede o limite máximo de exportação do SDK.');
        }
        const filename = sanitizeFilename(payload.filename, 'arquivo.txt');
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = filename;
        document.body.append(link);
        try {
            link.click();
        } finally {
            link.remove();
            setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        }
        return true;
    }

    throw new Error(`Ação desconhecida: ${action}`);
}

function onPluginMessage(id, message) {
    const instance = instances.get(id);
    if (!instance) return;
    if (message.type === 'ready' && instance.state === 'starting') {
        clearTimeout(instance.timer);
        instance.state = 'ready';
        instance.port.postMessage({ type: 'init', granted: instance.granted });
    } else if (message.type === 'rpc') {
        handleRpc(instance, message.action, message.payload)
            .then(result => {
                if (instances.has(id)) {
                    instance.port.postMessage({ type: 'rpc-result', id: message.id, ok: true, result });
                }
            })
            .catch(error => {
                if (instances.has(id)) {
                    instance.port.postMessage({ type: 'rpc-result', id: message.id, ok: false, error: error?.message || 'Erro interno.' });
                }
            });
    } else if (message.type === 'message') {
        document.dispatchEvent(new CustomEvent('pluggeding:plugin-message', { detail: { key: instance.key, data: message.data } }));
    }
}

function onWindowMessage(event) {
    if (!event.data || event.data.type !== 'pluggeding:hello') return;
    for (const [id, instance] of instances) {
        if (event.source !== instance.iframe.contentWindow) continue;
        if (instance.nonce === null || event.data.nonce !== instance.nonce) return;
        instance.nonce = null;
        const channel = new MessageChannel();
        instance.port = channel.port1;
        channel.port1.onmessage = message => onPluginMessage(id, message.data || {});
        instance.iframe.contentWindow.postMessage({ type: 'pluggeding:port' }, '*', [channel.port2]);
        return;
    }
}

/**
 * Mounts a plugin in the panel slot. Only one instance exists at a time.
 * @param {{ key: string, manifest: object|null, granted?: string[] }} detail
 */
export async function mountPlugin(detail) {
    const { key, manifest, granted: requestedGranted } = detail || {};
    destroyAll();
    if (!manifest) {
        showMessage('Não foi possível iniciar o aplicativo.');
        return;
    }

    const granted = Array.isArray(requestedGranted) ? [...requestedGranted] : [];
    const required = manifest.permissions?.required || [];
    const missingRequired = required.filter(perm => !granted.includes(perm));
    if (missingRequired.length > 0) {
        showMessage(`Permissões essenciais não concedidas: ${missingRequired.join(', ')}.`);
        return;
    }

    const id = randomToken(12).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    const nonce = randomToken(16);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    if (granted.includes('audio:record')) {
        iframe.setAttribute('allow', 'microphone');
    }
    iframe.setAttribute('title', manifest.name || 'Plugin');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.flex = '1';
    iframe.style.border = '0';

    const instance = { key, iframe, nonce, port: null, granted, state: 'starting', timer: null, recording: null };
    instances.set(id, instance);

    let inlineAssets = null;
    const base = baseUrl(manifest);
    if (isSameOriginBase(base)) {
        try {
            const [js, css] = await Promise.all([
                fetchText(base + (manifest.entry || 'index.mjs')),
                manifest.style ? fetchText(base + manifest.style) : Promise.resolve('')
            ]);
            if (!instances.has(id)) return;
            inlineAssets = { js, css };
        } catch (error) {
            endInstance(id, 'Não foi possível carregar os arquivos do aplicativo.');
            return;
        }
    }

    iframe.srcdoc = buildSrcdoc(manifest, id, nonce, inlineAssets);
    instance.timer = setTimeout(() => {
        if (instance.state === 'starting') endInstance(id, 'O aplicativo demorou demais para iniciar.');
    }, HANDSHAKE_TIMEOUT_MS);

    let firstLoad = true;
    iframe.addEventListener('load', () => {
        if (firstLoad) { firstLoad = false; return; }
        if (instance.state === 'ready') endInstance(id, 'O aplicativo foi encerrado.');
    });
    slot()?.replaceChildren(iframe);
}

export function destroyAll() {
    for (const id of [...instances.keys()]) endInstance(id, null);
    slot()?.replaceChildren();
}

export function initSdk() {
    window.addEventListener('message', onWindowMessage);
    document.addEventListener('pluggeding:panel-open', event => mountPlugin(event.detail));
    document.addEventListener('pluggeding:panel-close', () => destroyAll());
    document.addEventListener('pluggeding:permissions-updated', event => {
        const { key, granted } = event.detail || {};
        for (const instance of instances.values()) {
            if (instance.key === key && Array.isArray(granted)) {
                instance.granted = [...granted];
                instance.port?.postMessage({ type: 'permissions-updated', granted: instance.granted });
            }
        }
    });
}
