
/**
 * @file main.mjs
 * @description Portal logic shared by the store page (index.html) and the authorization page (auth.html).
 * @license The MIT License (MIT) - [https://github.com/Pluggeding/pluggeding.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
import MISH from './lib/AwesomeIndexedDB.mjs';
import { initPanels } from './ui/panels.mjs';
import { initSdk } from './sdk/pluggeding-sdk.mjs';

const CATALOG_URL = 'config/catalog.json';
const DB_NAME = 'pluggeding';
const STORES = [{ tbn: 'plugins' }, { tbn: 'preferences' }];
const GENERIC_ERROR = 'Não foi possível carregar os aplicativos. Tente novamente.';

const CATEGORY_LABELS = {
    saude: 'Saúde',
    comida: 'Comida',
    ferramentas: 'Ferramentas',
    produtividade: 'Produtividade'
};

const storage = MISH(DB_NAME, 1, false);
let connection = null;

const PAGE_SIZE = 20;

const state = {
    catalog: null,
    items: [],
    category: null,
    query: '',
    visibleCount: PAGE_SIZE,
    manifestTasks: new Map(),
    manifestErrors: new Set(),
    intersectionObserver: null,
    loadingMore: false
};

const auth = { nonce: null, replyOrigin: null, selected: new Set() };

async function db() {
    if (!connection) connection = await storage.open(STORES);
    return connection;
}

function el(tag, attributes = {}, children = []) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (value === null || value === undefined) continue;
        if (name === 'text') node.textContent = value;
        else if (name === 'class') node.className = value;
        else node.setAttribute(name, value);
    }
    for (const child of children) node.append(child);
    return node;
}

function svgEl(markup) {
    const template = document.createElement('template');
    template.innerHTML = markup.trim();
    return template.content.firstChild;
}

function categoryLabel(id) {
    if (!id) return 'Todos';
    return CATEGORY_LABELS[id] || id.charAt(0).toUpperCase() + id.slice(1);
}

function formatCategories(item) {
    const list = item.entry?.categories || item.manifest?.categories || [];
    return list.map(categoryLabel).join(', ') || 'Aplicativo';
}

function displayLabel(manifest) {
    if (!manifest) return 'Painel';
    if (manifest.display === 'fullscreen') return 'Tela cheia';
    const size = Number(manifest.panelSize);
    return Number.isFinite(size) && size > 0 ? `Painel ${size}%` : 'Painel';
}

function repoKey(source) {
    const match = /\/gh\/([^/]+\/[^/]+)\//.exec(source || '') || /(?:^|\/)plugins\/([^/]+)\//.exec(source || '');
    return match ? match[1] : null;
}

async function fetchJson(url) {
    const response = await fetch(url, { cache: 'default' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

function setProgress(done, total) {
    const bar = document.getElementById('progress-bar');
    if (!bar) return;
    const percent = total ? Math.round((done / total) * 100) : 0;
    bar.style.width = `${percent}%`;
    bar.setAttribute('aria-valuenow', String(percent));
    document.getElementById('progress')?.classList.toggle('d-none', done >= total && total > 0);
}

function showStatus(message) {
    const status = document.getElementById('status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('d-none', !message);
}

/*
 * O catálogo contém os dados necessários para desenhar os cartões.
 * Os manifestos individuais são carregados separadamente.
 */
async function loadCatalog() {
    const catalog = await fetchJson(CATALOG_URL);
    const items = catalog.plugins.map(entry => ({
        key: repoKey(entry.source),
        entry,
        manifest: null
    }));

    return { catalog, items };
}

/*
 * Carrega um manifesto apenas quando necessário.
 * A Promise é compartilhada para evitar requisições duplicadas.
 */
async function loadManifest(item) {
    if (!item) return null;
    if (item.manifest) return item.manifest;

    if (state.manifestTasks.has(item.key)) {
        return state.manifestTasks.get(item.key);
    }

    const task = fetchJson(item.entry.source)
        .then(manifest => {
            item.manifest = manifest;
            state.manifestErrors.delete(item.key);
            return manifest;
        })
        .catch(() => {
            state.manifestErrors.add(item.key);
            return null;
        })
        .finally(() => {
            state.manifestTasks.delete(item.key);
        });

    state.manifestTasks.set(item.key, task);
    return task;
}

/*
 * Carrega vários manifestos em paralelo.
 * Itens repetidos são removidos antes das requisições.
 */
async function loadManifests(items) {
    const unique = [
        ...new Map(
            items.filter(Boolean).map(item => [item.key, item])
        ).values()
    ];

    return Promise.all(unique.map(loadManifest));
}

async function loadAllManifests() {
    await loadManifests(state.items);
}

async function installedMap() {
    const conn = await db();
    const rows = await conn.read({ tbn: 'plugins', method: 'all' });
    return new Map(rows.map(row => [row.key, row]));
}

const PERMISSION_INFO = {
    'audio:record': {
        title: 'Gravação de áudio (Microfone)',
        description: 'Permite capturar áudio pelo microfone para gravar anotações de voz.'
    },
    'storage:local': {
        title: 'Armazenamento local (IndexedDB)',
        description: 'Permite salvar, listar e excluir arquivos e dados deste app neste navegador.'
    },
    'audio:download': {
        title: 'Exportar gravações',
        description: 'Permite baixar os arquivos de áudio gravados para o seu dispositivo.'
    },
    'files:image': {
        title: 'Seleção de imagem',
        description: 'Permite escolher uma imagem (PNG, JPEG ou WebP) filtrada pelo SDK.'
    },
    'image:download': {
        title: 'Baixar imagem modificada',
        description: 'Permite exportar a imagem com efeitos aplicados para o seu dispositivo.'
    },
    'files:text': {
        title: 'Seleção e leitura de arquivos de texto',
        description: 'Permite escolher um arquivo de texto (TXT, MD, JSON, CSV, XML, HTML, CSS ou JS) armazenado no dispositivo.'
    },
    'files:download': {
        title: 'Exportar arquivos',
        description: 'Permite gerar e baixar arquivos de texto ou dados criados pelo aplicativo para o seu dispositivo.'
    }
};

function describePermission(code) {
    return PERMISSION_INFO[code] || {
        title: code,
        description: 'Permissão declarada pelo aplicativo.'
    };
}

async function saveInstall(item, granted = []) {
    const conn = await db();
    await conn.update([{
        tbn: 'plugins',
        tbk: item.key,
        tbv: {
            key: item.key,
            source: item.entry.source,
            categories: item.entry.categories || [],
            granted: [...new Set(granted)],
            installedAt: Date.now()
        }
    }]);
}

async function updatePermissions(item, optionalGranted) {
    const conn = await db();
    const current = await conn.read({ tbn: 'plugins', tbk: item.key, method: 'one' });
    if (!current) return null;

    const required = item.manifest?.permissions?.required || [];
    const optional = item.manifest?.permissions?.optional || [];

    const nextGranted = [...new Set([
        ...required,
        ...optionalGranted.filter(code => optional.includes(code))
    ])];

    const updated = {
        ...current,
        granted: nextGranted
    };

    await conn.update([{ tbn: 'plugins', tbk: item.key, tbv: updated }]);

    document.dispatchEvent(new CustomEvent('pluggeding:permissions-updated', {
        detail: { key: item.key, granted: nextGranted }
    }));

    return updated;
}

async function removeInstall(key) {
    const conn = await db();
    await conn.delete([{ tbn: 'plugins', tbk: key }]);

    const saved = await conn.read({
        tbn: 'preferences',
        tbk: `plugin:${key}:`,
        method: 'like'
    });

    if (saved.length) {
        await conn.delete(saved.map(entry => ({
            tbn: 'preferences',
            tbk: entry.key
        })));
    }
}

async function openPlugin(item) {
    await loadManifest(item);

    const installed = await installedMap();
    const record = installed.get(item.key);
    const required = item.manifest?.permissions?.required || [];
    const granted = Array.isArray(record?.granted) ? record.granted : [];
    const hasAllRequired = required.every(p => granted.includes(p));

    if (required.length > 0 && !hasAllRequired) {
        openPermissionModal(item, true);
        return;
    }

    toggleDetailModal(false);
    toggleInstalledModal(false);

    // Ponto de integração: o SDK do portal assume a abertura (painel ou tela cheia) a partir daqui.
    document.dispatchEvent(new CustomEvent('pluggeding:open', {
        detail: { key: item.key, manifest: item.manifest, granted }
    }));
}

function safeImage(src, className, alt = '') {
    const img = el('img', {
        class: className,
        src: src || '',
        alt,
        referrerpolicy: 'no-referrer'
    });

    img.addEventListener('error', () => {
        img.style.opacity = '0';
    });

    return img;
}

function actionButtons(item, installed, sizeClass = 'btn-sm', secondaryClass = '') {
    if (!installed) {
        const installBtn = el('button', {
            type: 'button',
            class: `btn btn-play ${sizeClass}`,
            text: 'Instalar'
        });

        installBtn.addEventListener('click', event => {
            event.stopPropagation();
            onInstall(item);
        });

        return [installBtn];
    }

    const openBtn = el('button', {
        type: 'button',
        class: `btn btn-play ${sizeClass}`,
        text: 'Abrir'
    });

    const removeBtn = el('button', {
        type: 'button',
        class: `btn btn-outline-danger ${sizeClass} ${secondaryClass}`.trim(),
        text: 'Desinstalar'
    });

    openBtn.addEventListener('click', event => {
        event.stopPropagation();
        openPlugin(item);
    });

    removeBtn.addEventListener('click', event => {
        event.stopPropagation();
        onRemove(item);
    });

    return [openBtn, removeBtn];
}

function infoButton(item, extraClass = '') {
    const btn = el('button', {
        type: 'button',
        class: `store-info-btn ${extraClass}`.trim(),
        'aria-label': `Detalhes e permissões de ${item.manifest?.name || item.key || 'aplicativo'}`,
        title: 'Detalhes e permissões'
    }, [
        svgEl('<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>')
    ]);

    btn.addEventListener('click', event => {
        event.stopPropagation();
        openDetailModal(item);
    });

    return btn;
}

function featuredCard(item, installed) {
    const name = item.manifest?.name || item.key || 'Aplicativo';
    const description = item.manifest?.description || item.entry.description || '';
    const author = item.manifest?.author || 'Pluggeding';
    const version = item.manifest?.version ? `v${item.manifest.version}` : '';
    const statusText = installed ? 'Instalado' : version;
    const metaParts = [author, formatCategories(item), statusText].filter(Boolean).join(' · ');

    const cover = el('div', { class: 'store-featured-cover' }, [
        safeImage(item.entry.banner || '', 'store-featured-banner', `${name} banner`)
    ]);

    const icon = safeImage(item.entry.icon || '', 'store-featured-icon', name);
    const title = el('h2', {
        class: 'store-featured-title text-truncate mb-0',
        text: name
    });

    const primaryBtn = actionButtons(item, installed, 'btn-sm')[0];

    const lockup = el('div', { class: 'store-featured-lockup' }, [
        el('div', {
            class: 'd-flex align-items-center flex-grow-1',
            style: 'min-width: 0;'
        }, [
            icon,
            el('div', {
                class: 'ml-2 ml-md-3 flex-grow-1',
                style: 'min-width: 0;'
            }, [
                title,
                el('div', {
                    class: 'store-meta-line text-truncate',
                    text: metaParts
                }),
                el('p', {
                    class: 'store-featured-desc text-truncate mb-0',
                    text: description
                })
            ])
        ]),
        el('div', { class: 'store-card-actions' }, [primaryBtn])
    ]);

    const article = el('article', { class: 'store-featured-card' }, [cover, lockup]);

    article.addEventListener('click', () => openDetailModal(item));

    return article;
}

function card(item, installed) {
    const name = item.manifest?.name || item.key || 'Aplicativo';
    const description = item.entry.description || item.manifest?.description || '';
    const author = item.manifest?.author || 'Pluggeding';
    const version = item.manifest?.version ? `v${item.manifest.version}` : 'Local';

    const icon = safeImage(item.entry.icon || '', 'store-app-icon', name);
    const title = el('h3', {
        class: 'store-app-name text-truncate',
        text: name
    });

    const metaNodes = [
        document.createTextNode(`${formatCategories(item)} · ${author} · `),
        installed
            ? el('span', { class: 'store-installed-label', text: 'Instalado' })
            : document.createTextNode(version)
    ];

    const info = el('div', { class: 'store-app-info' }, [
        title,
        el('div', { class: 'store-app-meta text-truncate' }, metaNodes),
        el('p', { class: 'store-app-desc', text: description })
    ]);

    const actions = el('div', { class: 'store-card-actions' }, [
        ...actionButtons(item, installed, 'btn-sm', 'store-app-secondary'),
        infoButton(item, 'store-app-secondary')
    ]);

    const article = el('article', { class: 'store-app-item' }, [
        icon,
        el('div', { class: 'store-app-content' }, [info, actions])
    ]);

    article.addEventListener('click', () => openDetailModal(item));

    return article;
}

async function finishInstall(item, granted) {
    await saveInstall(item, granted);
    await renderStore();

    if (currentDetailKey === item.key) {
        const installed = await installedMap();
        renderDetailModal(item, installed.get(item.key) || null);
    }
}

async function onInstall(item) {
    await loadManifest(item);

    const permissions = item.manifest?.permissions || {
        required: [],
        optional: []
    };

    const required = permissions.required || [];
    const optional = permissions.optional || [];

    if (required.length === 0 && optional.length === 0) {
        await finishInstall(item, []);
        return;
    }

    openPermissionModal(item, false);
}

async function onRemove(item) {
    await removeInstall(item.key);
    await renderStore();

    if (currentDetailKey === item.key) {
        renderDetailModal(item, null);
    }
}

function renderCategories() {
    const root = document.getElementById('categories');
    if (!root) return;

    const categories = state.catalog?.categories || [];

    const tab = (id, label) => {
        const active = state.category === id;

        const button = el('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': String(active),
            class: `store-cat-btn ${active ? 'active' : ''}`,
            text: label
        });

        button.addEventListener('click', async () => {
            state.category = id;
            state.visibleCount = PAGE_SIZE;

            renderCategories();
            await renderStore();
        });

        return button;
    };

    root.replaceChildren(
        tab(null, 'Todos'),
        ...categories.map(c => tab(c, categoryLabel(c)))
    );
}

function matchesSearch(item, query) {
    if (!query) return true;

    const q = query.toLowerCase();

    const fields = [
        item.manifest?.name,
        item.key,
        item.entry?.description,
        item.manifest?.description,
        item.manifest?.author,
        ...(item.entry?.categories || []).map(categoryLabel)
    ];

    return fields.some(val => val && String(val).toLowerCase().includes(q));
}

function filteredItems() {
    return state.items.filter(item => {
        const catOk = !state.category ||
            (item.entry.categories || []).includes(state.category);

        return catOk && matchesSearch(item, state.query);
    });
}

/*
 * Observa o elemento no final da listagem.
 * Quando ele se aproxima da área visível, carrega a próxima página.
 */
function observeNextPage() {
    const sentinel = document.getElementById('grid-sentinel');

    if (!sentinel || state.visibleCount >= filteredItems().length) {
        state.intersectionObserver?.disconnect();
        state.intersectionObserver = null;
        return;
    }

    state.intersectionObserver?.disconnect();

    if (!('IntersectionObserver' in window)) {
        sentinel.textContent = 'Carregar mais aplicativos';
        sentinel.setAttribute('role', 'button');
        sentinel.tabIndex = 0;

        const load = () => loadNextPage();

        sentinel.onclick = load;

        sentinel.onkeydown = event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                load();
            }
        };

        return;
    }

    state.intersectionObserver = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
            loadNextPage();
        }
    }, {
        root: null,
        rootMargin: '500px 0px',
        threshold: 0
    });

    state.intersectionObserver.observe(sentinel);
}

async function loadNextPage() {
    if (state.loadingMore) return;

    const filtered = filteredItems();

    if (state.visibleCount >= filtered.length) return;

    state.loadingMore = true;

    const start = state.visibleCount;
    const end = Math.min(start + PAGE_SIZE, filtered.length);

    state.visibleCount = end;
    state.loadingMore = false;

    await renderStore();

    loadManifests(filtered.slice(start, end)).then(() => {
        renderStore();
    });
}

async function renderStore() {
    const installed = await installedMap();

    const countNode = document.getElementById('installed-count');

    if (countNode) {
        countNode.textContent = installed.size > 0 ? `(${installed.size})` : '';
    }

    const byKey = new Map(state.items.map(item => [item.key, item]));

    const featured = (state.catalog?.featured || [])
        .map(key => byKey.get(key))
        .filter(Boolean);

    const hasQuery = Boolean(state.query.trim());

    const featuredSection = document.getElementById('featured-section');

    if (featuredSection) {
        featuredSection.classList.toggle('d-none', hasQuery || featured.length === 0);
    }

    document.getElementById('featured')?.replaceChildren(
        ...featured.map(item => featuredCard(item, installed.has(item.key)))
    );

    const filtered = filteredItems();
    const shown = filtered.slice(0, state.visibleCount);

    const grid = document.getElementById('grid');

    if (!grid) return;

    const sentinel = el('div', {
        id: 'grid-sentinel',
        class: `store-load-sentinel ${shown.length < filtered.length ? '' : 'd-none'}`,
        style: 'grid-column: 1 / -1; min-height: 1px;'
    });

    grid.replaceChildren(
        ...shown.map(item => card(item, installed.has(item.key))),
        sentinel
    );

    document.getElementById('grid-empty')?.classList.toggle('d-none', filtered.length > 0);

    observeNextPage();
}

function toggleModal(modalId, backdropId, show) {
    const modal = document.getElementById(modalId);
    const backdrop = document.getElementById(backdropId);

    if (!modal || !backdrop) return;

    modal.classList.toggle('d-none', !show);
    modal.classList.toggle('d-block', show);
    backdrop.classList.toggle('d-none', !show);
}

function toggleInstalledModal(show) {
    toggleModal('installed-modal', 'installed-backdrop', show);
}

let currentDetailKey = null;

function toggleDetailModal(show) {
    if (!show) currentDetailKey = null;
    toggleModal('detail-modal', 'detail-backdrop', show);
}

function togglePermModal(show) {
    toggleModal('perm-modal', 'perm-backdrop', show);
}

function openPermissionModal(item, openAfter) {
    const body = document.getElementById('perm-body');
    if (!body) return;

    const name = item.manifest?.name || item.key || 'Aplicativo';
    const permissions = item.manifest?.permissions || {
        required: [],
        optional: []
    };

    const required = permissions.required || [];
    const optional = permissions.optional || [];

    const selectedRequired = new Set();
    const selectedOptional = new Set();

    const header = el('div', {
        class: 'd-flex align-items-center mb-3'
    }, [
        safeImage(item.entry.icon || '', 'store-installed-icon', name),
        el('div', { class: 'ml-3' }, [
            el('div', { class: 'font-weight-bold', text: name }),
            el('div', {
                class: 'small text-muted',
                text: 'Conceda as permissões necessárias para continuar.'
            })
        ])
    ]);

    const warning = el('p', {
        class: 'small text-danger mb-3',
        text: required.length
            ? 'Todas as permissões essenciais são obrigatórias para instalar este aplicativo.'
            : ''
    });

    const confirmBtn = el('button', {
        type: 'button',
        class: 'btn btn-play',
        text: openAfter ? 'Autorizar e abrir' : 'Confirmar e instalar'
    });

    const cancelBtn = el('button', {
        type: 'button',
        class: 'btn btn-outline-secondary mr-2',
        text: 'Recusar'
    });

    function syncState() {
        const allReq = required.every(p => selectedRequired.has(p));

        confirmBtn.disabled = !allReq;
        warning.classList.toggle('d-none', allReq || required.length === 0);
    }

    function buildGroup(title, list, targetSet, isRequired) {
        if (!list.length) return null;

        const cards = list.map(code => {
            const info = describePermission(code);
            const cb = el('input', { type: 'checkbox' });

            cb.addEventListener('change', () => {
                if (cb.checked) targetSet.add(code);
                else targetSet.delete(code);

                syncState();
            });

            return el('label', { class: 'perm-check-card' }, [
                cb,
                el('div', {}, [
                    el('div', {
                        class: 'small font-weight-bold',
                        text: `${info.title} (${code})`
                    }),
                    el('div', {
                        class: 'small text-muted',
                        text: info.description
                    })
                ])
            ]);
        });

        return el('div', { class: 'mb-3' }, [
            el('div', {
                class: `small font-weight-bold mb-2 ${isRequired ? 'text-danger' : 'text-dark'}`,
                text: title
            }),
            ...cards
        ]);
    }

    const reqGroup = buildGroup(
        'Permissões essenciais (obrigatórias)',
        required,
        selectedRequired,
        true
    );

    const optGroup = buildGroup(
        'Permissões opcionais (você escolhe)',
        optional,
        selectedOptional,
        false
    );

    cancelBtn.addEventListener('click', () => togglePermModal(false));

    confirmBtn.addEventListener('click', async () => {
        if (!required.every(p => selectedRequired.has(p))) return;

        const granted = [...selectedRequired, ...selectedOptional];

        togglePermModal(false);

        await finishInstall(item, granted);

        if (openAfter) await openPlugin(item);
    });

    const actions = el('div', {
        class: 'd-flex justify-content-end pt-2'
    }, [cancelBtn, confirmBtn]);

    body.replaceChildren(
        header,
        ...(reqGroup ? [reqGroup] : []),
        ...(optGroup ? [optGroup] : []),
        warning,
        actions
    );

    syncState();
    togglePermModal(true);
}

function optionalPermissionsEditor(item, installedRecord, onUpdated) {
    const optional = item.manifest?.permissions?.optional || [];

    if (!optional.length || !installedRecord) return null;

    const grantedSet = new Set(
        Array.isArray(installedRecord.granted) ? installedRecord.granted : []
    );

    const wrap = el('div', {}, optional.map(code => {
        const info = describePermission(code);
        const cb = el('input', { type: 'checkbox' });

        cb.checked = grantedSet.has(code);

        const statusText = el('span', {
            class: cb.checked ? 'text-success' : 'text-muted',
            text: cb.checked ? ' · Concedida' : ' · Não concedida'
        });

        cb.addEventListener('change', async () => {
            if (cb.checked) grantedSet.add(code);
            else grantedSet.delete(code);

            const updated = await updatePermissions(item, [...grantedSet]);

            statusText.className = cb.checked ? 'text-success' : 'text-muted';
            statusText.textContent = cb.checked ? ' · Concedida' : ' · Não concedida';

            if (onUpdated && updated) onUpdated(updated);
        });

        return el('label', { class: 'perm-check-card' }, [
            cb,
            el('div', { style: 'min-width: 0;' }, [
                el('div', { class: 'small font-weight-bold' }, [
                    document.createTextNode(`${info.title} (${code})`),
                    statusText
                ]),
                el('div', {
                    class: 'small text-muted',
                    text: info.description
                })
            ])
        ]);
    }));

    return wrap;
}

function permissionsList(items, emptyText, isRequired, installedRecord) {
    if (!items || !items.length) {
        return el('p', {
            class: 'small text-muted mb-0',
            text: emptyText
        });
    }

    const grantedSet = Array.isArray(installedRecord?.granted)
        ? new Set(installedRecord.granted)
        : null;

    return el('ul', {
        class: 'list-unstyled mb-0 small'
    }, items.map(perm => {
        const info = describePermission(perm);

        const statusLabel = grantedSet
            ? (grantedSet.has(perm) ? ' · Concedida' : ' · Não concedida')
            : '';

        const statusClass = grantedSet
            ? (grantedSet.has(perm) ? 'text-success' : 'text-muted')
            : (isRequired ? 'text-danger' : 'text-dark');

        return el('li', { class: 'mb-2' }, [
            el('div', {
                class: `font-weight-medium ${statusClass}`,
                text: `${info.title} (${perm})${statusLabel}`
            }),
            el('div', {
                class: 'text-muted',
                text: info.description
            })
        ]);
    }));
}

function renderDetailModal(item, installedRecord) {
    const body = document.getElementById('detail-body');
    if (!body) return;

    const installed = Boolean(installedRecord);
    const name = item.manifest?.name || item.key || 'Aplicativo';
    const description = item.manifest?.description || item.entry.description || 'Sem descrição.';
    const author = item.manifest?.author || 'Pluggeding';
    const version = item.manifest?.version
        ? `Versão ${item.manifest.version}`
        : 'Versão local';

    const permissions = item.manifest?.permissions || {
        required: [],
        optional: []
    };

    const meta = [
        author,
        formatCategories(item),
        version,
        displayLabel(item.manifest)
    ].filter(Boolean).join(' · ');

    const headerActions = el('div', {
        class: 'store-card-actions mt-3 mt-md-0'
    }, actionButtons(item, installed, ''));

    const topRow = el('div', {
        class: 'd-flex flex-column flex-md-row align-items-md-center justify-content-between mb-3 mb-md-4'
    }, [
        el('div', {
            class: 'd-flex align-items-center',
            style: 'min-width: 0;'
        }, [
            safeImage(item.entry.icon || '', 'detail-icon', name),
            el('div', {
                class: 'ml-3 flex-grow-1',
                style: 'min-width: 0;'
            }, [
                el('h4', {
                    class: 'mb-1 font-weight-bold',
                    text: name
                }),
                el('div', {
                    class: 'store-meta-line',
                    text: meta
                })
            ])
        ]),
        headerActions
    ]);

    const bannerSection = item.entry.banner
        ? el('div', { class: 'mb-4' }, [
            safeImage(item.entry.banner, 'detail-banner', `${name} banner`)
        ])
        : el('div');

    const aboutSection = el('div', { class: 'mb-4' }, [
        el('h6', {
            class: 'detail-section-label',
            text: 'Sobre este aplicativo'
        }),
        el('p', {
            class: 'text-muted mb-0',
            text: description
        })
    ]);

    const optionalEditor = installed
        ? optionalPermissionsEditor(item, installedRecord)
        : null;

    const permSection = el('div', {
        class: 'detail-perm-box mb-3'
    }, [
        el('h6', {
            class: 'detail-section-label mb-3',
            text: 'Segurança e permissões'
        }),
        el('div', { class: 'row' }, [
            el('div', {
                class: 'col-md-6 mb-3 mb-md-0'
            }, [
                el('div', {
                    class: 'small font-weight-bold mb-2',
                    text: 'Permissões essenciais'
                }),
                permissionsList(
                    permissions.required,
                    'Nenhuma permissão essencial solicitada.',
                    true,
                    installedRecord
                )
            ]),
            el('div', { class: 'col-md-6' }, [
                el('div', {
                    class: 'small font-weight-bold mb-2',
                    text: installed && optionalEditor
                        ? 'Permissões opcionais (gerenciar)'
                        : 'Permissões opcionais'
                }),
                optionalEditor || permissionsList(
                    permissions.optional,
                    'Nenhuma permissão opcional declarada.',
                    false,
                    installedRecord
                )
            ])
        ])
    ]);

    const infoLine = el('div', {
        class: 'small text-muted d-flex flex-wrap justify-content-between pt-2'
    }, [
        el('span', {
            text: `SDK compatível: ${item.manifest?.sdk || '>=1.0.0'}`
        }),
        el('span', {
            text: 'Armazenamento local neste navegador (IndexedDB)'
        })
    ]);

    body.replaceChildren(
        topRow,
        bannerSection,
        aboutSection,
        permSection,
        infoLine
    );
}

async function openDetailModal(item) {
    currentDetailKey = item.key;

    await loadManifest(item);

    const installed = await installedMap();

    renderDetailModal(item, installed.get(item.key) || null);
    toggleDetailModal(true);
}

const expandedInstalledPerms = new Set();

async function renderInstalledModal() {
    const installed = await installedMap();
    const rows = state.items.filter(item => installed.has(item.key));

    await loadManifests(rows);

    const list = document.getElementById('installed-list');

    list.replaceChildren(...rows.map(item => {
        const name = item.manifest?.name || item.key;
        const record = installed.get(item.key);

        const permissions = item.manifest?.permissions || {
            required: [],
            optional: []
        };

        const required = permissions.required || [];
        const optional = permissions.optional || [];
        const hasAnyPerms = required.length > 0 || optional.length > 0;

        const dateStr = record?.installedAt
            ? `Instalado em ${new Date(record.installedAt).toLocaleDateString('pt-BR')}`
            : formatCategories(item);

        const subLine = el('div', {
            class: 'small text-muted text-truncate'
        });

        function refreshSubLine(rec) {
            const grantedSet = new Set(
                Array.isArray(rec?.granted) ? rec.granted : []
            );

            const optCount = optional.filter(code => grantedSet.has(code)).length;
            const optPart = optional.length ? ` · ${optCount}/${optional.length} opcionais` : '';

            subLine.textContent = `${formatCategories(item)} · ${dateStr}${optPart}`;
        }

        refreshSubLine(record);

        const open = el('button', {
            type: 'button',
            class: 'btn btn-sm btn-play',
            text: 'Abrir'
        });

        const remove = el('button', {
            type: 'button',
            class: 'btn btn-sm btn-outline-danger',
            text: 'Remover'
        });

        open.addEventListener('click', () => {
            toggleInstalledModal(false);
            openPlugin(item);
        });

        remove.addEventListener('click', async () => {
            expandedInstalledPerms.delete(item.key);
            await removeInstall(item.key);
            await renderInstalledModal();
            await renderStore();
        });

        const actionBtns = [open];
        let permBox = null;

        if (hasAnyPerms) {
            const isOpen = expandedInstalledPerms.has(item.key);

            const permBtn = el('button', {
                type: 'button',
                class: 'btn btn-sm btn-play-outline',
                'aria-expanded': String(isOpen),
                text: optional.length ? 'Permissões' : 'Ver permissões'
            });

            const optEditor = optionalPermissionsEditor(item, record, updated => {
                refreshSubLine(updated);

                if (currentDetailKey === item.key) {
                    renderDetailModal(item, updated);
                }
            });

            permBox = el('div', {
                class: `store-installed-perms ${isOpen ? '' : 'd-none'}`.trim()
            }, [
                ...(optional.length ? [
                    el('div', {
                        class: 'small font-weight-bold mb-2',
                        text: 'Permissões opcionais (ative ou desative quando quiser)'
                    }),
                    optEditor
                ] : []),
                ...(required.length ? [
                    el('div', {
                        class: `small font-weight-bold ${optional.length ? 'mt-3 ' : ''}mb-2`,
                        text: 'Permissões essenciais (obrigatórias)'
                    }),
                    permissionsList(required, '', true, record)
                ] : [])
            ]);

            permBtn.addEventListener('click', () => {
                const show = !expandedInstalledPerms.has(item.key);

                if (show) expandedInstalledPerms.add(item.key);
                else expandedInstalledPerms.delete(item.key);

                permBox.classList.toggle('d-none', !show);
                permBtn.setAttribute('aria-expanded', String(show));
            });

            actionBtns.push(permBtn);
        }

        actionBtns.push(remove);

        const topRow = el('div', {
            class: 'store-installed-row'
        }, [
            el('div', {
                class: 'd-flex align-items-center',
                style: 'min-width: 0;'
            }, [
                safeImage(item.entry.icon || '', 'store-installed-icon', name),
                el('div', {
                    class: 'ml-3',
                    style: 'min-width: 0;'
                }, [
                    el('div', {
                        class: 'store-installed-name text-truncate',
                        text: name
                    }),
                    subLine
                ])
            ]),
            el('div', {
                class: 'store-installed-actions shrink-0'
            }, actionBtns)
        ]);

        return el('div', {
            class: 'store-installed-entry'
        }, [
            topRow,
            ...(permBox ? [permBox] : [])
        ]);
    }));

    document.getElementById('installed-empty').classList.toggle('d-none', rows.length > 0);
}

async function startIndex() {
    initPanels();
    initSdk();

    document.getElementById('installed-open').addEventListener('click', async () => {
        await renderInstalledModal();
        toggleInstalledModal(true);
    });

    document.getElementById('installed-close').addEventListener('click', () => {
        toggleInstalledModal(false);
    });

    document.getElementById('installed-backdrop').addEventListener('click', () => {
        toggleInstalledModal(false);
    });

    document.getElementById('detail-close')?.addEventListener('click', () => {
        toggleDetailModal(false);
    });

    document.getElementById('detail-backdrop')?.addEventListener('click', () => {
        toggleDetailModal(false);
    });

    document.getElementById('perm-close')?.addEventListener('click', () => {
        togglePermModal(false);
    });

    document.getElementById('perm-backdrop')?.addEventListener('click', () => {
        togglePermModal(false);
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            toggleInstalledModal(false);
            toggleDetailModal(false);
            togglePermModal(false);
        }
    });

    const searchInput = document.getElementById('store-search');
    const searchClear = document.getElementById('store-search-clear');

    if (searchInput) {
        searchInput.addEventListener('input', async () => {
            state.query = searchInput.value;
            state.visibleCount = PAGE_SIZE;

            searchClear?.classList.toggle('d-none', !state.query);

            if (state.query.trim()) {
                await loadAllManifests();
            }

            await renderStore();
        });
    }

    if (searchClear && searchInput) {
        searchClear.addEventListener('click', async () => {
            searchInput.value = '';
            state.query = '';
            state.visibleCount = PAGE_SIZE;

            searchClear.classList.add('d-none');
            searchInput.focus();

            await renderStore();
        });
    }

    document.getElementById('grid-reset')?.addEventListener('click', async () => {
        state.category = null;
        state.query = '';
        state.visibleCount = PAGE_SIZE;

        if (searchInput) searchInput.value = '';

        searchClear?.classList.add('d-none');

        renderCategories();
        await renderStore();
    });

    try {
        const { catalog, items } = await loadCatalog();

        state.catalog = catalog;
        state.items = items;

        renderCategories();
        showStatus('');

        // Exibe imediatamente os cartões usando os metadados do catálogo.
        await renderStore();

        const byKey = new Map(items.map(item => [item.key, item]));

        const featured = (catalog.featured || [])
            .map(key => byKey.get(key))
            .filter(Boolean);

        // Primeiro: manifestos dos cinco destaques.
        await loadManifests(featured);

        // Atualiza os destaques com os dados completos.
        await renderStore();

        // Depois: manifestos da primeira página, sem bloquear a interface.
        loadManifests(items.slice(0, PAGE_SIZE)).then(() => {
            renderStore();
        });

        setProgress(1, 1);
    } catch (error) {
        showStatus(GENERIC_ERROR);
    }
}

function authRow(item, selected) {
    const name = item.manifest?.name || item.key;

    const check = el('button', {
        type: 'button',
        class: `auth-check ${selected ? 'selected' : ''}`,
        'aria-pressed': String(selected),
        'aria-label': `Autorizar ${name}`
    });

    const row = el('li', {
        class: 'auth-row'
    }, [
        safeImage(item.entry.icon || '', 'auth-row-icon', name),
        el('div', {
            class: 'auth-row-name'
        }, [
            el('div', { text: name }),
            el('div', {
                class: 'small text-muted',
                text: formatCategories(item)
            })
        ]),
        check
    ]);

    check.addEventListener('click', () => {
        const on = !auth.selected.has(item.key);

        if (on) auth.selected.add(item.key);
        else auth.selected.delete(item.key);

        check.classList.toggle('selected', on);
        check.setAttribute('aria-pressed', String(on));
    });

    return row;
}

function reply(manifests) {
    if (window.opener && auth.nonce && auth.replyOrigin) {
        window.opener.postMessage({
            type: 'pluggeding:result',
            nonce: auth.nonce,
            manifests
        }, auth.replyOrigin);
    }

    auth.nonce = null;
    window.close();
}

async function onAuthorize() {
    const conn = await db();

    const chosen = state.items.filter(item => auth.selected.has(item.key));

    await loadManifests(chosen);

    if (chosen.length) {
        await conn.update(chosen.map(item => ({
            tbn: 'plugins',
            tbk: item.key,
            tbv: {
                key: item.key,
                source: item.entry.source,
                categories: item.entry.categories || [],
                installedAt: Date.now()
            }
        })));
    }

    reply(chosen.map(item => item.manifest).filter(Boolean));
}

function onAuthMessage(event) {
    if (event.source !== window.opener) return;

    const data = event.data;

    if (!data || data.type !== 'pluggeding:nonce' || typeof data.nonce !== 'string') {
        return;
    }

    if (auth.nonce) return;

    auth.nonce = data.nonce;
    auth.replyOrigin = event.origin;
}

async function startAuth() {
    document.getElementById('auth-allow').addEventListener('click', onAuthorize);

    document.getElementById('auth-deny').addEventListener('click', () => {
        reply([]);
    });

    window.addEventListener('message', onAuthMessage);

    window.opener?.postMessage({
        type: 'pluggeding:ready'
    }, '*');

    try {
        const { catalog, items } = await loadCatalog();

        state.catalog = catalog;
        state.items = items;

        const installed = await installedMap();
        const byKey = new Map(items.map(item => [item.key, item]));
        const hasRecord = installed.size > 0;

        const source = hasRecord
            ? items.filter(item => installed.has(item.key))
            : (catalog.featured || []).map(key => byKey.get(key)).filter(Boolean);

        await loadManifests(source);

        document.getElementById('auth-subtitle').textContent = hasRecord
            ? 'Seus aplicativos instalados'
            : 'Aplicativos em destaque';

        document.getElementById('auth-list').replaceChildren(
            ...source.map(item => authRow(item, false))
        );

        if (!source.length) {
            showStatus(GENERIC_ERROR);
        }
    } catch (error) {
        showStatus(GENERIC_ERROR);
    }
}

if (document.body.dataset.page === 'auth') {
    startAuth();
} else {
    startIndex();
}
