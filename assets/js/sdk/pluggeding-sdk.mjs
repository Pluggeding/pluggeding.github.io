/**
 * @file pluggeding-sdk.mjs
 * @description Host side of the Pluggeding SDK for the portal: mounts a plugin in a sandboxed iframe (srcdoc) inside the slide panel, runs the handshake, and tears the instance down on close, navigation or timeout.
 * @license The MIT License (MIT) - [https://github.com/Pluggeding/pluggeding.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */

const HANDSHAKE_TIMEOUT_MS = 10000;
const instances = new Map();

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
    const protocol = source.protocol || 'https';
    return `${protocol}://${source.host}${source.path}`;
}

function slot() {
    return document.getElementById('plugin-slot');
}

function showMessage(text) {
    const node = slot();
    node.replaceChildren();
    const paragraph = document.createElement('p');
    paragraph.className = 'text-muted small p-3';
    paragraph.textContent = text;
    node.append(paragraph);
}

/**
 * Communication script placed inline in the srcdoc. It answers the handshake and
 * exposes window.pluggeding for the plugin. The nonce is replaced before use.
 */
const COMM_SCRIPT = `(() => {
    const NONCE = "__NONCE__";
    window.parent.postMessage({ type: "pluggeding:hello", nonce: NONCE }, "*");
    window.addEventListener("message", event => {
        if (event.source !== window.parent || !event.data || event.data.type !== "pluggeding:port") return;
        const port = event.ports[0];
        if (!port) return;
        port.onmessage = message => {
            const data = message.data || {};
            if (data.type === "init") {
                document.getElementById("pluggeding-mask")?.remove();
                document.dispatchEvent(new CustomEvent("pluggeding:init", { detail: { granted: data.granted || [] } }));
            }
        };
        window.pluggeding = { post: payload => port.postMessage({ type: "message", data: payload }) };
        port.postMessage({ type: "ready" });
    });
})();`;

function buildSrcdoc(manifest, instanceId, nonce) {
    const base = baseUrl(manifest);
    const title = escapeHtml(manifest?.name || 'Plugin');
    const csp = `default-src 'none'; script-src 'nonce-${nonce}' ${base}; style-src 'nonce-${nonce}' ${base}; img-src ${base}; font-src ${base}; media-src ${base}; connect-src 'none'`;
    const style = manifest?.style ? `<link rel="stylesheet" href="${escapeHtml(base + manifest.style)}">` : '';
    const entry = escapeHtml(base + (manifest?.entry || 'index.mjs'));
    return `<!DOCTYPE html>
<html lang="en-US">
    <head>
        <meta charset="UTF-8">
        <meta http-equiv="Content-Security-Policy" content="${csp}">
        <title>${title}</title>
        ${style}
        <style nonce="${nonce}">#pluggeding-mask{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#fff}.pg-spinner{width:28px;height:28px;border:3px solid #e9ecef;border-top-color:#5bc0de;border-radius:50%;animation:pg-spin .8s linear infinite}@keyframes pg-spin{to{transform:rotate(360deg)}}</style>
    </head>
    <body>
        <div id="pluggeding-mask"><div class="pg-spinner"></div></div>
        <div id="app-${instanceId}" style="width:100%;height:100%"></div>
        <script nonce="${nonce}">${COMM_SCRIPT.replace('__NONCE__', nonce)}</script>
        <script type="module" src="${entry}"></script>
    </body>
</html>`;
}

function endInstance(id, reason) {
    const instance = instances.get(id);
    if (!instance) return;
    clearTimeout(instance.timer);
    instance.port?.close();
    instance.iframe.remove();
    instances.delete(id);
    if (reason) showMessage(reason);
}

function onPluginMessage(id, message) {
    const instance = instances.get(id);
    if (!instance) return;
    if (message.type === 'ready' && instance.state === 'starting') {
        clearTimeout(instance.timer);
        instance.state = 'ready';
        instance.port.postMessage({ type: 'init', granted: instance.granted });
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
 * @param {{ key: string, manifest: object|null }} detail
 */
export function mountPlugin(detail) {
    const { key, manifest } = detail || {};
    destroyAll();
    if (!manifest) {
        showMessage('Não foi possível iniciar o plugin.');
        return;
    }
    const id = randomToken(12).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    const nonce = randomToken(16);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('title', manifest.name || 'Plugin');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
    iframe.srcdoc = buildSrcdoc(manifest, id, nonce);
    const granted = manifest.permissions?.optional || [];
    const instance = { key, iframe, nonce, port: null, granted, state: 'starting', timer: null };
    instances.set(id, instance);
    instance.timer = setTimeout(() => {
        if (instance.state === 'starting') endInstance(id, 'O plugin demorou demais para iniciar.');
    }, HANDSHAKE_TIMEOUT_MS);
    // O primeiro load é o do próprio srcdoc (pode ocorrer depois do handshake, porque os módulos carregam depois).
    // A partir dele, qualquer novo load significa navegação ou recarga do plugin.
    let firstLoad = true;
    iframe.addEventListener('load', () => {
        if (firstLoad) { firstLoad = false; return; }
        if (instance.state === 'ready') endInstance(id, 'O plugin foi encerrado.');
    });
    slot().replaceChildren(iframe);
}

export function destroyAll() {
    for (const id of [...instances.keys()]) endInstance(id, null);
    slot()?.replaceChildren();
}

export function initSdk() {
    window.addEventListener('message', onWindowMessage);
    document.addEventListener('pluggeding:panel-open', event => mountPlugin(event.detail));
    document.addEventListener('pluggeding:panel-close', () => destroyAll());
}

