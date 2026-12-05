const STORAGE_KEY = 'regex_lab_v1';

const FLAGS_META = [
    { id: 'g', label: 'g', title: 'Global (todas as ocorrências)' },
    { id: 'i', label: 'i', title: 'Case insensitive (ignorar maiúsculas/minúsculas)' },
    { id: 'm', label: 'm', title: 'Multiline (^ e $ por linha)' },
    { id: 's', label: 's', title: 'DotAll (. inclui quebras de linha)' },
    { id: 'u', label: 'u', title: 'Unicode' }
];

const EXAMPLES = [
    {
        title: 'E-mail válido',
        pattern: '([\\w.%+-]+)@([a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})',
        flags: 'g',
        sample: 'Contatos: ana.silva@empresa.com.br, suporte@pluggeding.org e invalido@dominio.',
        note: 'Captura usuário no grupo 1 e domínio no grupo 2.'
    },
    {
        title: 'Data DD/MM/AAAA',
        pattern: '\\b(\\d{2})/(\\d{2})/(\\d{4})\\b',
        flags: 'g',
        sample: 'Reunião em 05/12/2026 e entrega final em 18/01/2027.',
        note: 'Captura dia, mês e ano em 3 grupos distintos.'
    },
    {
        title: 'Cores HEX (#RGB / #RRGGBB)',
        pattern: '#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\\b',
        flags: 'gi',
        sample: 'Paleta: #01875f, #FF5733, #abc e inválido #12345.',
        note: 'Identifica códigos hexadecimais de 3 ou 6 dígitos.'
    },
    {
        title: 'CPF formatado',
        pattern: '\\b\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}\\b',
        flags: 'g',
        sample: 'Documento: 123.456.789-00 e outro teste 999.888.777-66.',
        note: 'Corresponde ao formato padrão 000.000.000-00.'
    },
    {
        title: 'Links HTTP/HTTPS',
        pattern: 'https?://[\\w.-]+(?:/[\\w./?%&=-]*)?',
        flags: 'gi',
        sample: 'Acesse https://pluggeding.org/docs?v=1 ou http://localhost:3000/teste.',
        note: 'Encontra URLs iniciadas com http:// ou https://.'
    },
    {
        title: 'Tags HTML simples',
        pattern: '<([a-zA-Z][a-zA-Z0-9]*)\\b[^>]*>(.*?)</\\1>',
        flags: 'gs',
        sample: '<title>Pluggedin</title> e <strong>Foco</strong>.',
        note: 'Usa retrovisor \\1 para casar abertura e fechamento.'
    }
];

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined) continue;
        if (k === 'text') node.textContent = v;
        else if (k === 'class') node.className = v;
        else node.setAttribute(k, v);
    }
    for (const c of children) node.append(c);
    return node;
}

function getRoot() {
    let root = document.querySelector('[id^="app-"]') || document.getElementById('app') || document.getElementById('pg-plugin-root');
    if (!root) {
        root = document.createElement('div');
        root.id = 'pg-plugin-root';
        document.body.append(root);
    }
    return root;
}

function hasStoragePerm() {
    return Boolean(window.pluggeding?.granted?.includes('storage:local'));
}

function copyText(text) {
    let copied = false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    document.body.append(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    try {
        copied = document.execCommand('copy');
    } catch {
        copied = false;
    }
    ta.remove();
    if (!copied && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
    }
}

const state = {
    tab: 'lab', // 'lab' | 'examples' | 'saved'
    pattern: EXAMPLES[0].pattern,
    flags: new Set(['g']),
    testText: EXAMPLES[0].sample,
    favorites: [],
    history: [],
    flash: ''
};

async function persistOptional() {
    if (!hasStoragePerm()) return;
    try {
        await window.pluggeding.storage.set(STORAGE_KEY, {
            favorites: state.favorites,
            history: state.history
        });
    } catch {
        // Optional storage revoked or unavailable; keep in session memory
    }
}

function showFlash(msg) {
    state.flash = msg;
    render();
    setTimeout(() => {
        if (state.flash === msg) {
            state.flash = '';
            render();
        }
    }, 2000);
}

function flagsString() {
    return FLAGS_META.map(f => f.id).filter(id => state.flags.has(id)).join('');
}

function evaluateRegex(pattern, flags, text) {
    if (!pattern) {
        return { valid: false, empty: true, error: 'Digite uma expressão regular acima.', matches: [] };
    }
    let re;
    try {
        re = new RegExp(pattern, flags);
    } catch (err) {
        return { valid: false, empty: false, error: err?.message || 'Expressão regular inválida.', matches: [] };
    }

    const matches = [];
    if (!flags.includes('g')) {
        const m = re.exec(text);
        if (m) {
            matches.push({
                full: m[0],
                index: m.index,
                end: m.index + m[0].length,
                groups: m.slice(1),
                named: m.groups ? { ...m.groups } : null
            });
        }
    } else {
        let m;
        let guard = 0;
        while ((m = re.exec(text)) !== null && guard < 1000) {
            matches.push({
                full: m[0],
                index: m.index,
                end: m.index + m[0].length,
                groups: m.slice(1),
                named: m.groups ? { ...m.groups } : null
            });
            if (m[0].length === 0) re.lastIndex += 1;
            guard += 1;
        }
    }
    return { valid: true, matches };
}

function explainRegex(pattern, flags) {
    const items = [];
    const tokens = [
        [/\^/g, '^', 'Âncora de início do texto ou linha (com flag m).'],
        [/\$/g, '$', 'Âncora de fim do texto ou linha (com flag m).'],
        [/\\d/g, '\\d', 'Qualquer dígito numérico (0 a 9).'],
        [/\\D/g, '\\D', 'Qualquer caractere que NÃO seja dígito.'],
        [/\\w/g, '\\w', 'Caractere alfanumérico ou underline (a-z, A-Z, 0-9, _).'],
        [/\\s/g, '\\s', 'Espaço em branco, tabulação ou quebra de linha.'],
        [/\\b/g, '\\b', 'Limite de palavra (entre letra/dígito e separador).'],
        [/\\\+/g, '\\+', 'Sinal literal "+"'],
        [/\(\?:/g, '(?:...)', 'Grupo sem captura (agrupamento lógico).'],
        [/\(\?</g, '(?<nome>...)', 'Grupo com captura nomeada.'],
        [/\((?!\?)/g, '(...)', 'Grupo de captura enumerado.'],
        [/\[[^\]]+\]/g, '[...]', 'Conjunto/classe de caracteres permitidos.'],
        [/\{\d+,?\d*\}/g, '{m,n}', 'Quantificador de repetições exatas ou por faixa.'],
        [/\+/g, '+', 'Quantificador: 1 ou mais ocorrências.'],
        [/\*/g, '*', 'Quantificador: 0 ou mais ocorrências.'],
        [/\?/g, '?', 'Quantificador opcional (0 ou 1) ou modo não-guloso.'],
        [/\|/g, '|', 'Alternância lógica ("OU").'],
        [/\./g, '.', 'Corresponde a qualquer caractere (exceto quebra de linha sem flag s).']
    ];

    for (const [re, sym, desc] of tokens) {
        if (re.test(pattern)) items.push({ sym, desc });
    }
    for (const f of FLAGS_META) {
        if (flags.includes(f.id)) items.push({ sym: `flag ${f.id}`, desc: f.title });
    }
    return items;
}

function renderHighlightedText(box, text, matches) {
    if (!matches.length) {
        box.textContent = text || '(vazio)';
        return;
    }
    const frag = document.createDocumentFragment();
    let cursor = 0;
    matches.forEach((m, idx) => {
        if (m.index > cursor) frag.append(document.createTextNode(text.slice(cursor, m.index)));
        const chunk = m.full || '∅';
        const mark = el('mark', {
            class: idx % 2 === 0 ? 'rx-mark' : 'rx-mark rx-mark-alt',
            title: `Match #${idx + 1} (${m.index}..${m.end})`,
            text: chunk
        });
        frag.append(mark);
        cursor = m.end;
    });
    if (cursor < text.length) frag.append(document.createTextNode(text.slice(cursor)));
    box.replaceChildren(frag);
}

function refreshLiveOutputs() {
    const flags = flagsString();
    const res = evaluateRegex(state.pattern, flags, state.testText);

    const statusBar = document.querySelector('.rx-status');
    const hlBox = document.querySelector('.rx-highlight-box');
    const matchesBox = document.querySelector('.rx-matches-list');
    const explainBox = document.querySelector('.rx-explain-list');
    const flagsPreview = document.querySelector('.rx-flags-preview');

    if (flagsPreview) flagsPreview.textContent = flags;
    if (!statusBar || !hlBox || !matchesBox || !explainBox) return;

    if (!res.valid) {
        statusBar.className = 'rx-status err';
        statusBar.replaceChildren(
            el('span', { text: res.empty ? res.error : `Erro na expressão: ${res.error}` }),
            el('span', { text: state.flash || (hasStoragePerm() ? 'Armazenamento ativo' : 'Modo sessão') })
        );
        hlBox.textContent = state.testText;
        matchesBox.replaceChildren(el('span', { class: 'rx-note', text: 'Nenhuma correspondência.' }));
    } else {
        statusBar.className = 'rx-status ok';
        statusBar.replaceChildren(
            el('span', { text: `${res.matches.length} correspondência(s) encontrada(s)` }),
            el('span', { text: state.flash || (hasStoragePerm() ? 'Armazenamento ativo' : 'Modo sessão') })
        );
        renderHighlightedText(hlBox, state.testText, res.matches);

        if (!res.matches.length) {
            matchesBox.replaceChildren(el('span', { class: 'rx-note', text: 'Padrão válido, mas sem correspondências no texto de teste.' }));
        } else {
            matchesBox.replaceChildren(...res.matches.slice(0, 60).map((m, idx) => {
                const body = [
                    el('div', { class: 'rx-match-head' }, [
                        el('span', { text: `Match #${idx + 1}` }),
                        el('span', { text: `Índice ${m.index}..${m.end} (${m.full.length} chars)` })
                    ]),
                    el('div', { class: 'rx-code', text: m.full === '' ? '(string vazia)' : m.full })
                ];
                if (m.groups.length) {
                    m.groups.forEach((g, gi) => {
                        body.push(el('div', { text: `Grupo ${gi + 1}: ${g === undefined ? 'undefined' : `"${g}"`}` }));
                    });
                }
                if (m.named && Object.keys(m.named).length) {
                    body.push(el('div', { text: `Grupos nomeados: ${JSON.stringify(m.named)}` }));
                }
                return el('div', { class: 'rx-match-item' }, body);
            }));
        }
    }

    const exp = explainRegex(state.pattern, flags);
    if (!exp.length) {
        explainBox.replaceChildren(el('span', { class: 'rx-note', text: 'Correspondência literal de texto exato.' }));
    } else {
        explainBox.replaceChildren(...exp.map(item =>
            el('div', { class: 'rx-explain-row' }, [
                el('span', { class: 'rx-code', text: item.sym }),
                el('span', { text: item.desc })
            ])
        ));
    }
}

function renderLabTab(app) {
    const patternIn = el('input', {
        type: 'text',
        class: 'rx-pattern-input',
        value: state.pattern,
        placeholder: 'Escreva a expressão regular...',
        spellcheck: 'false'
    });
    patternIn.addEventListener('input', () => {
        state.pattern = patternIn.value;
        refreshLiveOutputs();
    });

    const flagBtns = FLAGS_META.map(f => {
        const b = el('button', {
            type: 'button',
            class: `rx-flag-btn${state.flags.has(f.id) ? ' active' : ''}`,
            text: f.label,
            title: f.title
        });
        b.addEventListener('click', () => {
            if (state.flags.has(f.id)) state.flags.delete(f.id);
            else state.flags.add(f.id);
            b.classList.toggle('active', state.flags.has(f.id));
            refreshLiveOutputs();
        });
        return b;
    });

    const copyRegexBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm', text: 'Copiar Regex' });
    copyRegexBtn.addEventListener('click', () => {
        copyText(`/${state.pattern}/${flagsString()}`);
        showFlash('Expressão copiada!');
    });

    const copyMatchesBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm', text: 'Copiar matches' });
    copyMatchesBtn.addEventListener('click', () => {
        const res = evaluateRegex(state.pattern, flagsString(), state.testText);
        if (!res.valid || !res.matches.length) return showFlash('Sem matches para copiar.');
        copyText(res.matches.map(m => m.full).join('\n'));
        showFlash(`${res.matches.length} resultado(s) copiado(s)!`);
    });

    const saveHistBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm', text: 'Salvar no histórico' });
    saveHistBtn.addEventListener('click', async () => {
        if (!state.pattern) return;
        state.history.unshift({
            id: uid(),
            pattern: state.pattern,
            flags: flagsString(),
            sample: state.testText,
            savedAt: new Date().toISOString()
        });
        if (state.history.length > 40) state.history.length = 40;
        await persistOptional();
        showFlash('Salvo no histórico!');
    });

    const favBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm rx-btn-primary', text: '★ Favoritar' });
    favBtn.addEventListener('click', async () => {
        if (!state.pattern) return;
        state.favorites.unshift({
            id: uid(),
            title: `/${state.pattern}/${flagsString()}`,
            pattern: state.pattern,
            flags: flagsString(),
            sample: state.testText
        });
        await persistOptional();
        showFlash('Adicionado aos favoritos!');
    });

    const patternCard = el('section', { class: 'rx-pattern-card' }, [
        el('div', { class: 'rx-pattern-row' }, [
            el('div', { class: 'rx-regex-box' }, [
                el('span', { class: 'rx-slash', text: '/' }),
                patternIn,
                el('span', { class: 'rx-slash', text: '/' }),
                el('span', { class: 'rx-flags-preview', text: flagsString() })
            ]),
            el('div', { class: 'rx-flags-bar' }, flagBtns)
        ]),
        el('div', { class: 'rx-pattern-row' }, [copyRegexBtn, copyMatchesBtn, saveHistBtn, favBtn]),
        el('div', { class: 'rx-status ok' })
    ]);

    const testTa = el('textarea', { class: 'rx-textarea', spellcheck: 'false', placeholder: 'Cole ou digite o texto de teste aqui...' });
    testTa.value = state.testText;
    testTa.addEventListener('input', () => {
        state.testText = testTa.value;
        refreshLiveOutputs();
    });

    const leftCol = el('div', { class: 'rx-card' }, [
        el('h3', { text: 'Texto de teste' }),
        testTa,
        el('h3', { text: 'Destaque visual das correspondências' }),
        el('div', { class: 'rx-highlight-box' })
    ]);

    const rightCol = el('div', { class: 'rx-card' }, [
        el('h3', { text: 'Correspondências & Grupos capturados' }),
        el('div', { class: 'rx-matches-list' }),
        el('h3', { text: 'Explicação do padrão' }),
        el('div', { class: 'rx-explain-list' })
    ]);

    app.append(patternCard, el('div', { class: 'rx-grid-2' }, [leftCol, rightCol]));
    refreshLiveOutputs();
}

function renderExamplesTab(app) {
    const grid = el('div', { class: 'rx-examples-grid' }, EXAMPLES.map(ex => {
        const useBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm rx-btn-primary', text: 'Carregar no laboratório' });
        useBtn.addEventListener('click', () => {
            state.pattern = ex.pattern;
            state.flags = new Set(ex.flags.split(''));
            state.testText = ex.sample;
            state.tab = 'lab';
            render();
        });
        return el('article', { class: 'rx-example-card' }, [
            el('strong', { text: ex.title }),
            el('div', { class: 'rx-code', text: `/${ex.pattern}/${ex.flags}` }),
            el('div', { class: 'rx-note', text: ex.note }),
            el('div', {}, [useBtn])
        ]);
    }));

    app.append(el('div', { class: 'rx-card' }, [
        el('h3', { text: 'Biblioteca de padrões prontos' }),
        grid
    ]));
}

function renderSavedTab(app) {
    const makeList = (title, list, onDelete) => {
        const box = el('div', { class: 'rx-matches-list' });
        if (!list.length) {
            box.append(el('span', { class: 'rx-note', text: 'Nenhum registro ainda.' }));
        } else {
            for (const item of list) {
                const loadBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm rx-btn-primary', text: 'Abrir' });
                loadBtn.addEventListener('click', () => {
                    state.pattern = item.pattern;
                    state.flags = new Set((item.flags || 'g').split(''));
                    state.testText = item.sample || '';
                    state.tab = 'lab';
                    render();
                });
                const delBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm rx-btn-danger', text: 'Remover' });
                delBtn.addEventListener('click', () => onDelete(item.id));
                box.append(el('div', { class: 'rx-match-item' }, [
                    el('div', { class: 'rx-code', text: `/${item.pattern}/${item.flags}` }),
                    el('div', { class: 'rx-pattern-row' }, [loadBtn, delBtn])
                ]));
            }
        }
        return el('section', { class: 'rx-card' }, [el('h3', { text: title }), box]);
    };

    const notice = !hasStoragePerm()
        ? el('div', { class: 'rx-note', text: 'Permissão opcional "storage:local" desativada: favoritos e histórico são mantidos durante esta sessão.' })
        : null;

    if (notice) app.append(notice);
    app.append(
        makeList(`Favoritos (${state.favorites.length})`, state.favorites, async (id) => {
            state.favorites = state.favorites.filter(x => x.id !== id);
            await persistOptional();
            render();
        }),
        makeList(`Histórico de testes (${state.history.length})`, state.history, async (id) => {
            state.history = state.history.filter(x => x.id !== id);
            await persistOptional();
            render();
        })
    );
}

function render() {
    const root = getRoot();
    const tabs = [
        { id: 'lab', label: 'Laboratório' },
        { id: 'examples', label: 'Biblioteca de Exemplos' },
        { id: 'saved', label: `Favoritos & Histórico (${state.favorites.length + state.history.length})` }
    ].map(t => {
        const b = el('button', { type: 'button', class: `rx-tab${state.tab === t.id ? ' active' : ''}`, text: t.label });
        b.addEventListener('click', () => { state.tab = t.id; render(); });
        return b;
    });

    const app = el('div', { class: 'rx-app' }, [
        el('header', { class: 'rx-topbar' }, [el('div', { class: 'rx-tabs' }, tabs)])
    ]);

    if (state.tab === 'lab') renderLabTab(app);
    else if (state.tab === 'examples') renderExamplesTab(app);
    else renderSavedTab(app);

    root.replaceChildren(app);
}

let initialized = false;
async function onInit() {
    if (initialized) return;
    initialized = true;
    if (hasStoragePerm()) {
        try {
            const saved = await window.pluggeding.storage.get(STORAGE_KEY);
            if (saved && typeof saved === 'object') {
                if (Array.isArray(saved.favorites)) state.favorites = saved.favorites;
                if (Array.isArray(saved.history)) state.history = saved.history;
            }
        } catch {
            // Optional storage unavailable
        }
    }
    render();
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
