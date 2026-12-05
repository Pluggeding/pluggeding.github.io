const STORAGE_KEY = 'json_docs_v1';

const SAMPLE_JSON = JSON.stringify({
    projeto: 'Pluggedin Store',
    versao: '1.0.0',
    ativo: true,
    recursos: ['offline', 'sandbox-seguro', 'armazenamento-local'],
    config: {
        tema: 'claro',
        limiteItens: 50,
        telemetria: null
    }
}, null, 2);

const SAMPLE_COMPARE = JSON.stringify({
    projeto: 'Pluggedin Store',
    versao: '1.1.0',
    ativo: true,
    recursos: ['offline', 'sandbox-seguro', 'comparador-json'],
    config: {
        tema: 'escuro',
        limiteItens: 50,
        backupAutomatico: true
    }
}, null, 2);

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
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

function lineColFromIndex(text, index) {
    const clamped = Math.max(0, Math.min(index, text.length));
    const slice = text.slice(0, clamped);
    const lines = slice.split('\n');
    return {
        line: lines.length,
        col: lines[lines.length - 1].length + 1,
        index: clamped
    };
}

function findJsonSyntaxIndexFallback(text) {
    let i = 0;
    const n = text.length;
    const skipWs = () => {
        while (i < n && /\s/.test(text[i])) i++;
    };
    const fail = () => i;

    const parseValue = () => {
        skipWs();
        if (i >= n) return false;
        const ch = text[i];
        if (ch === '{') return parseObject();
        if (ch === '[') return parseArray();
        if (ch === '"') return parseString();
        if (ch === 't') return matchLiteral('true');
        if (ch === 'f') return matchLiteral('false');
        if (ch === 'n') return matchLiteral('null');
        if (ch === '-' || (ch >= '0' && ch <= '9')) return parseNumber();
        return false;
    };

    const matchLiteral = (lit) => {
        for (let k = 0; k < lit.length; k++) {
            if (text[i] !== lit[k]) return false;
            i++;
        }
        return true;
    };

    const parseString = () => {
        if (text[i] !== '"') return false;
        i++;
        while (i < n) {
            const c = text[i];
            if (c === '"') { i++; return true; }
            if (c === '\\') {
                i++;
                if (i >= n) return false;
                const esc = text[i];
                if (!'"\\/bfnrtu'.includes(esc)) return false;
                if (esc === 'u') {
                    for (let h = 0; h < 4; h++) {
                        i++;
                        if (i >= n || !/[0-9a-fA-F]/.test(text[i])) return false;
                    }
                }
                i++;
                continue;
            }
            if (c.charCodeAt(0) < 0x20) return false;
            i++;
        }
        return false;
    };

    const parseNumber = () => {
        if (text[i] === '-') i++;
        if (i >= n) return false;
        if (text[i] === '0') {
            i++;
        } else if (text[i] >= '1' && text[i] <= '9') {
            while (i < n && text[i] >= '0' && text[i] <= '9') i++;
        } else {
            return false;
        }
        if (text[i] === '.') {
            i++;
            if (i >= n || text[i] < '0' || text[i] > '9') return false;
            while (i < n && text[i] >= '0' && text[i] <= '9') i++;
        }
        if (text[i] === 'e' || text[i] === 'E') {
            i++;
            if (text[i] === '+' || text[i] === '-') i++;
            if (i >= n || text[i] < '0' || text[i] > '9') return false;
            while (i < n && text[i] >= '0' && text[i] <= '9') i++;
        }
        return true;
    };

    const parseArray = () => {
        i++;
        skipWs();
        if (text[i] === ']') { i++; return true; }
        while (i < n) {
            if (!parseValue()) return false;
            skipWs();
            if (text[i] === ',') { i++; continue; }
            if (text[i] === ']') { i++; return true; }
            return false;
        }
        return false;
    };

    const parseObject = () => {
        i++;
        skipWs();
        if (text[i] === '}') { i++; return true; }
        while (i < n) {
            skipWs();
            if (!parseString()) return false;
            skipWs();
            if (text[i] !== ':') return false;
            i++;
            if (!parseValue()) return false;
            skipWs();
            if (text[i] === ',') { i++; continue; }
            if (text[i] === '}') { i++; return true; }
            return false;
        }
        return false;
    };

    if (!parseValue()) return fail();
    skipWs();
    if (i < n) return fail();
    return Math.max(0, n - 1);
}

function validateJson(text) {
    const trimmed = text.trim();
    if (!trimmed) {
        return { valid: false, empty: true, message: 'Documento vazio.', line: 1, col: 1, index: 0 };
    }
    try {
        const parsed = JSON.parse(text);
        return { valid: true, parsed };
    } catch (err) {
        const msg = String(err?.message || 'JSON inválido');
        const posMatch = msg.match(/(?:position|pos)\s+(\d+)/i);
        const lcMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);

        let loc;
        if (lcMatch) {
            const line = Number(lcMatch[1]);
            const col = Number(lcMatch[2]);
            const lines = text.split('\n');
            let idx = 0;
            for (let r = 0; r < line - 1 && r < lines.length; r++) idx += lines[r].length + 1;
            idx += Math.max(0, col - 1);
            loc = { line, col, index: idx };
        } else if (posMatch) {
            loc = lineColFromIndex(text, Number(posMatch[1]));
        } else {
            loc = lineColFromIndex(text, findJsonSyntaxIndexFallback(text));
        }
        return { valid: false, message: msg, line: loc.line, col: loc.col, index: loc.index };
    }
}

function renderHighlightedJson(preNode, text) {
    const frag = document.createDocumentFragment();
    const tokenRegex = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|[{}\[\],:])/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            frag.append(document.createTextNode(text.slice(lastIndex, match.index)));
        }
        const tok = match[0];
        let cls = 'tok-punct';
        if (tok.startsWith('"')) {
            cls = match[2] ? 'tok-key' : 'tok-str';
        } else if (tok === 'true' || tok === 'false') {
            cls = 'tok-bool';
        } else if (tok === 'null') {
            cls = 'tok-null';
        } else if (/^-?\d/.test(tok)) {
            cls = 'tok-num';
        }
        frag.append(el('span', { class: cls, text: tok }));
        lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
        frag.append(document.createTextNode(text.slice(lastIndex)));
    }
    if (text.endsWith('\n')) {
        frag.append(document.createTextNode(' '));
    }
    preNode.replaceChildren(frag);
}

function computeDiff(a, b, path = '$', out = []) {
    if (Object.is(a, b)) return out;
    const typeA = Array.isArray(a) ? 'array' : a === null ? 'null' : typeof a;
    const typeB = Array.isArray(b) ? 'array' : b === null ? 'null' : typeof b;

    if (typeA !== typeB || (typeA !== 'object' && typeA !== 'array')) {
        out.push({ kind: 'mod', path, before: a, after: b });
        return out;
    }

    if (typeA === 'array') {
        const maxLen = Math.max(a.length, b.length);
        for (let i = 0; i < maxLen; i++) {
            const p = `${path}[${i}]`;
            if (i >= a.length) out.push({ kind: 'add', path: p, after: b[i] });
            else if (i >= b.length) out.push({ kind: 'rem', path: p, before: a[i] });
            else computeDiff(a[i], b[i], p, out);
        }
        return out;
    }

    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
        const p = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? `${path}.${k}` : `${path}["${k}"]`;
        if (!(k in a)) out.push({ kind: 'add', path: p, after: b[k] });
        else if (!(k in b)) out.push({ kind: 'rem', path: p, before: a[k] });
        else computeDiff(a[k], b[k], p, out);
    }
    return out;
}

const state = {
    tab: 'editor', // 'editor' | 'compare' | 'history'
    docName: 'exemplo-config.json',
    text: SAMPLE_JSON,
    compareText: SAMPLE_COMPARE,
    treeSearch: '',
    collapsedPaths: new Set(),
    diffFilter: 'all',
    history: [
        { id: uid(), name: 'exemplo-config.json', updatedAt: new Date().toISOString(), content: SAMPLE_JSON }
    ],
    flash: ''
};

async function persistHistory() {
    await window.pluggeding.storage.set(STORAGE_KEY, { history: state.history });
}

function showFlash(msg) {
    state.flash = msg;
    render();
    setTimeout(() => {
        if (state.flash === msg) {
            state.flash = '';
            render();
        }
    }, 2400);
}

function openExportModal(title, content) {
    const ta = el('textarea', { class: 'je-plain-textarea', readonly: '' });
    ta.value = content;
    const close = () => back.remove();
    const copyBtn = el('button', { type: 'button', class: 'je-btn je-btn-primary', text: 'Copiar JSON' });
    copyBtn.addEventListener('click', () => {
        copyText(content);
        copyBtn.textContent = 'Copiado!';
        setTimeout(() => { copyBtn.textContent = 'Copiar JSON'; }, 1500);
    });
    const closeBtn = el('button', { type: 'button', class: 'je-btn', text: 'Fechar' });
    closeBtn.addEventListener('click', close);

    const modal = el('div', { class: 'je-modal' }, [
        el('div', { class: 'je-modal-head' }, [el('h3', { text: title }), closeBtn]),
        ta,
        el('div', { class: 'je-modal-foot' }, [copyBtn])
    ]);
    const back = el('div', { class: 'je-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
}

function openSaveModal() {
    const nameIn = el('input', { type: 'text', class: 'je-input', value: state.docName || 'documento.json', placeholder: 'Nome do documento' });
    const close = () => back.remove();

    const saveBtn = el('button', { type: 'button', class: 'je-btn je-btn-primary', text: 'Salvar no histórico' });
    saveBtn.addEventListener('click', async () => {
        const name = nameIn.value.trim() || 'documento.json';
        state.docName = name;
        const existing = state.history.find(h => h.name === name);
        if (existing) {
            existing.content = state.text;
            existing.updatedAt = new Date().toISOString();
        } else {
            state.history.unshift({
                id: uid(),
                name,
                updatedAt: new Date().toISOString(),
                content: state.text
            });
        }
        await persistHistory();
        close();
        showFlash(`Documento "${name}" salvo no histórico.`);
    });

    const cancelBtn = el('button', { type: 'button', class: 'je-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', close);

    const modal = el('div', { class: 'je-modal' }, [
        el('div', { class: 'je-modal-head' }, [el('h3', { text: 'Salvar documento JSON' }), cancelBtn]),
        nameIn,
        el('div', { class: 'je-modal-foot' }, [saveBtn])
    ]);
    const back = el('div', { class: 'je-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    nameIn.focus();
}

function buildTreeDom(value, keyLabel, path, query) {
    const isArray = Array.isArray(value);
    const isObj = value !== null && typeof value === 'object';
    const q = query.trim().toLowerCase();

    const keyMatch = q && keyLabel !== null && String(keyLabel).toLowerCase().includes(q);
    const valText = isObj ? '' : String(value);
    const valMatch = q && !isObj && valText.toLowerCase().includes(q);

    if (!isObj) {
        let valCls = 'je-t-str';
        let display = `"${value}"`;
        if (typeof value === 'number') { valCls = 'je-t-num'; display = String(value); }
        else if (typeof value === 'boolean') { valCls = 'je-t-bool'; display = String(value); }
        else if (value === null) { valCls = 'je-t-null'; display = 'null'; }

        const row = el('div', { class: `je-tree-row${keyMatch || valMatch ? ' match' : ''}` });
        if (keyLabel !== null) row.append(el('span', { class: 'je-t-key', text: `${keyLabel}:` }));
        row.append(el('span', { class: valCls, text: display }));
        return row;
    }

    const entries = isArray ? value.map((v, i) => [String(i), v]) : Object.entries(value);
    const collapsed = state.collapsedPaths.has(path) && !q;
    const toggleBtn = el('button', { type: 'button', class: 'je-tree-toggle', text: collapsed ? '+' : '−' });
    toggleBtn.addEventListener('click', () => {
        if (state.collapsedPaths.has(path)) state.collapsedPaths.delete(path);
        else state.collapsedPaths.add(path);
        render();
    });

    const row = el('div', { class: `je-tree-row${keyMatch ? ' match' : ''}` }, [toggleBtn]);
    if (keyLabel !== null) row.append(el('span', { class: 'je-t-key', text: `${keyLabel}:` }));
    row.append(el('span', {
        class: 'je-t-meta',
        text: isArray ? `Array(${entries.length})` : `Object{${entries.length}}`
    }));

    const wrap = el('div', {}, [row]);
    if (!collapsed && entries.length) {
        const childrenBox = el('div', { class: 'je-tree-node' });
        for (const [k, v] of entries) {
            const childPath = isArray ? `${path}[${k}]` : `${path}.${k}`;
            childrenBox.append(buildTreeDom(v, k, childPath, query));
        }
        wrap.append(childrenBox);
    }
    return wrap;
}

function updateValidationAndViews(validation, gutterNode, treeBodyNode, statusBox) {
    const linesCount = state.text.split('\n').length;
    const gutterFrag = document.createDocumentFragment();
    for (let i = 1; i <= linesCount; i++) {
        const isErr = !validation.valid && !validation.empty && validation.line === i;
        gutterFrag.append(el('div', { class: `je-gutter-line${isErr ? ' err' : ''}`, text: String(i) }));
    }
    gutterNode.replaceChildren(gutterFrag);

    if (validation.valid) {
        statusBox.className = 'je-status-bar je-status-valid';
        statusBox.replaceChildren(
            el('div', { class: 'je-status-msg' }, [
                el('span', { text: `✓ JSON válido • ${linesCount} linhas • ${state.text.length} caracteres` })
            ]),
            el('span', { class: 'je-t-meta', text: state.flash || state.docName })
        );
        treeBodyNode.replaceChildren(buildTreeDom(validation.parsed, null, '$', state.treeSearch));
    } else {
        statusBox.className = 'je-status-bar je-status-invalid';
        const gotoBtn = el('button', { type: 'button', class: 'je-btn je-btn-sm', text: `Ir para linha ${validation.line}` });
        gotoBtn.addEventListener('click', () => {
            const ta = document.querySelector('.je-textarea');
            if (ta) {
                ta.focus();
                ta.setSelectionRange(validation.index, Math.min(state.text.length, validation.index + 1));
            }
        });
        statusBox.replaceChildren(
            el('div', { class: 'je-status-msg' }, [
                el('span', { text: `✕ Erro na linha ${validation.line}, coluna ${validation.col}` }),
                el('span', { class: 'je-err-code', text: validation.message })
            ]),
            gotoBtn
        );
        treeBodyNode.replaceChildren(el('div', { class: 'je-empty', text: 'Corrija o erro de sintaxe para visualizar a árvore de propriedades.' }));
    }
}

function renderEditorTab(rootContainer) {
    const validation = validateJson(state.text);

    const statusBox = el('div', { class: 'je-status-bar' });
    const gutter = el('div', { class: 'je-gutter' });
    const pre = el('pre', { class: 'je-highlight-layer' });
    const textarea = el('textarea', { class: 'je-textarea', spellcheck: 'false' });
    textarea.value = state.text;

    renderHighlightedJson(pre, state.text);

    const searchIn = el('input', {
        type: 'search',
        class: 'je-input je-search',
        value: state.treeSearch,
        placeholder: 'Pesquisar chave ou valor...'
    });
    const treeBody = el('div', { class: 'je-tree-body' });

    const syncScroll = () => {
        pre.scrollTop = textarea.scrollTop;
        pre.scrollLeft = textarea.scrollLeft;
        gutter.scrollTop = textarea.scrollTop;
    };

    textarea.addEventListener('scroll', syncScroll);
    textarea.addEventListener('input', () => {
        state.text = textarea.value;
        renderHighlightedJson(pre, state.text);
        const v = validateJson(state.text);
        updateValidationAndViews(v, gutter, treeBody, statusBox);
    });

    searchIn.addEventListener('input', () => {
        state.treeSearch = searchIn.value;
        const v = validateJson(state.text);
        if (v.valid) {
            treeBody.replaceChildren(buildTreeDom(v.parsed, null, '$', state.treeSearch));
        }
    });

    const expandAllBtn = el('button', { type: 'button', class: 'je-btn je-btn-sm', text: 'Expandir' });
    expandAllBtn.addEventListener('click', () => {
        state.collapsedPaths.clear();
        const v = validateJson(state.text);
        if (v.valid) treeBody.replaceChildren(buildTreeDom(v.parsed, null, '$', state.treeSearch));
    });

    updateValidationAndViews(validation, gutter, treeBody, statusBox);

    const format2Btn = el('button', { type: 'button', class: 'je-btn je-btn-sm', text: 'Formatar (2)' });
    format2Btn.addEventListener('click', () => {
        const v = validateJson(state.text);
        if (!v.valid) return showFlash('Corrija o JSON antes de formatar.');
        state.text = JSON.stringify(v.parsed, null, 2);
        render();
    });

    const format4Btn = el('button', { type: 'button', class: 'je-btn je-btn-sm', text: 'Formatar (4)' });
    format4Btn.addEventListener('click', () => {
        const v = validateJson(state.text);
        if (!v.valid) return showFlash('Corrija o JSON antes de formatar.');
        state.text = JSON.stringify(v.parsed, null, 4);
        render();
    });

    const minifyBtn = el('button', { type: 'button', class: 'je-btn je-btn-sm', text: 'Compactar' });
    minifyBtn.addEventListener('click', () => {
        const v = validateJson(state.text);
        if (!v.valid) return showFlash('Corrija o JSON antes de compactar.');
        state.text = JSON.stringify(v.parsed);
        render();
    });

    const copyBtn = el('button', { type: 'button', class: 'je-btn je-btn-sm', text: 'Copiar' });
    copyBtn.addEventListener('click', () => {
        copyText(state.text);
        showFlash('JSON copiado!');
    });

    const leftPanel = el('div', { class: 'je-panel' }, [
        el('div', { class: 'je-panel-head' }, [
            el('span', { class: 'je-panel-title', text: 'Editor JSON' }),
            el('div', { class: 'je-actions' }, [format2Btn, format4Btn, minifyBtn, copyBtn])
        ]),
        el('div', { class: 'je-editor-shell' }, [
            gutter,
            el('div', { class: 'je-code-stage' }, [pre, textarea])
        ])
    ]);

    const rightPanel = el('div', { class: 'je-panel' }, [
        el('div', { class: 'je-panel-head' }, [
            el('span', { class: 'je-panel-title', text: 'Árvore de Propriedades' }),
            expandAllBtn
        ]),
        el('div', { class: 'je-panel-head' }, [searchIn]),
        treeBody
    ]);

    rootContainer.append(statusBox, el('div', { class: 'je-workspace' }, [leftPanel, rightPanel]));
}

function renderCompareTab(rootContainer) {
    const taA = el('textarea', { class: 'je-plain-textarea', spellcheck: 'false' });
    taA.value = state.text;
    taA.addEventListener('input', () => { state.text = taA.value; drawDiff(); });

    const taB = el('textarea', { class: 'je-plain-textarea', spellcheck: 'false' });
    taB.value = state.compareText;
    taB.addEventListener('input', () => { state.compareText = taB.value; drawDiff(); });

    const loadHistSel = el('select', { class: 'je-select' }, [
        el('option', { value: '', text: 'Carregar do histórico em B...' }),
        ...state.history.map(h => el('option', { value: h.id, text: h.name }))
    ]);
    loadHistSel.addEventListener('change', () => {
        const found = state.history.find(h => h.id === loadHistSel.value);
        if (found) {
            state.compareText = found.content;
            taB.value = found.content;
            drawDiff();
        }
    });

    const diffList = el('div', { class: 'je-diff-list' });
    const summaryText = el('span', { class: 'je-t-meta' });

    const drawDiff = () => {
        const va = validateJson(state.text);
        const vb = validateJson(state.compareText);
        if (!va.valid || !vb.valid) {
            summaryText.textContent = 'Ambos os documentos precisam ser JSON válidos.';
            diffList.replaceChildren(el('div', {
                class: 'je-empty',
                text: `${!va.valid ? `Doc A erro (L${va.line}:C${va.col}). ` : ''}${!vb.valid ? `Doc B erro (L${vb.line}:C${vb.col}).` : ''}`
            }));
            return;
        }
        const allDiffs = computeDiff(va.parsed, vb.parsed);
        const visible = allDiffs.filter(d => state.diffFilter === 'all' || d.kind === state.diffFilter);
        summaryText.textContent = `${allDiffs.length} diferença(s) encontrada(s)`;

        if (!visible.length) {
            diffList.replaceChildren(el('div', {
                class: 'je-empty',
                text: allDiffs.length ? 'Nenhuma diferença neste filtro.' : 'Os dois documentos JSON são estruturalmente idênticos.'
            }));
            return;
        }

        const items = visible.map(d => {
            const cls = d.kind === 'add' ? 'je-diff-add' : d.kind === 'rem' ? 'je-diff-rem' : 'je-diff-mod';
            const badge = d.kind === 'add' ? '+ Adicionado' : d.kind === 'rem' ? '− Removido' : '~ Alterado';
            const detail = d.kind === 'add'
                ? JSON.stringify(d.after)
                : d.kind === 'rem'
                    ? JSON.stringify(d.before)
                    : `${JSON.stringify(d.before)} → ${JSON.stringify(d.after)}`;
            return el('div', { class: `je-diff-item ${cls}` }, [
                el('span', { text: `${badge}  ${d.path}` }),
                el('span', { text: detail })
            ]);
        });
        diffList.replaceChildren(...items);
    };

    const filterBtns = [
        { id: 'all', label: 'Todas' },
        { id: 'add', label: 'Adicionadas' },
        { id: 'mod', label: 'Alteradas' },
        { id: 'rem', label: 'Removidas' }
    ].map(f => {
        const b = el('button', { type: 'button', class: `je-tab${state.diffFilter === f.id ? ' active' : ''}`, text: f.label });
        b.addEventListener('click', () => { state.diffFilter = f.id; render(); });
        return b;
    });

    drawDiff();

    rootContainer.append(
        el('div', { class: 'je-diff-inputs' }, [
            el('div', { class: 'je-card' }, [
                el('strong', { text: 'Documento A (Editor atual)' }),
                taA
            ]),
            el('div', { class: 'je-card' }, [
                el('div', { class: 'je-topbar' }, [
                    el('strong', { text: 'Documento B (Comparação)' }),
                    loadHistSel
                ]),
                taB
            ])
        ]),
        el('div', { class: 'je-card' }, [
            el('div', { class: 'je-topbar' }, [
                el('div', { class: 'je-tabs' }, filterBtns),
                summaryText
            ]),
            diffList
        ])
    );
}

function renderHistoryTab(rootContainer) {
    const list = el('div', { class: 'je-hist-list' });
    if (!state.history.length) {
        list.append(el('div', { class: 'je-empty', text: 'Nenhum documento salvo ainda.' }));
    } else {
        for (const item of state.history) {
            const v = validateJson(item.content);
            const openBtn = el('button', { type: 'button', class: 'je-btn je-btn-sm je-btn-primary', text: 'Abrir no editor' });
            openBtn.addEventListener('click', () => {
                state.docName = item.name;
                state.text = item.content;
                state.tab = 'editor';
                render();
            });
            const compBtn = el('button', { type: 'button', class: 'je-btn je-btn-sm', text: 'Usar no Diff (B)' });
            compBtn.addEventListener('click', () => {
                state.compareText = item.content;
                state.tab = 'compare';
                render();
            });
            const delBtn = el('button', { type: 'button', class: 'je-btn je-btn-sm je-btn-danger', text: 'Excluir' });
            delBtn.addEventListener('click', async () => {
                state.history = state.history.filter(h => h.id !== item.id);
                await persistHistory();
                render();
            });

            list.append(el('div', { class: 'je-hist-item' }, [
                el('div', {}, [
                    el('div', { class: 'je-hist-title', text: item.name }),
                    el('div', {
                        class: 'je-hist-meta',
                        text: `${v.valid ? 'Válido' : 'Inválido'} • ${item.content.length} caracteres • ${new Date(item.updatedAt).toLocaleString('pt-BR')}`
                    })
                ]),
                el('div', { class: 'je-actions' }, [openBtn, compBtn, delBtn])
            ]));
        }
    }
    rootContainer.append(el('div', { class: 'je-card' }, [
        el('strong', { text: 'Documentos salvos' }),
        list
    ]));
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

function render() {
    const root = getRoot();

    const tabs = [
        { id: 'editor', label: 'Editor e Árvore' },
        { id: 'compare', label: 'Comparar JSON' },
        { id: 'history', label: `Histórico (${state.history.length})` }
    ].map(t => {
        const b = el('button', { type: 'button', class: `je-tab${state.tab === t.id ? ' active' : ''}`, text: t.label });
        b.addEventListener('click', () => { state.tab = t.id; render(); });
        return b;
    });

    const fileInput = el('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', class: 'je-hidden-file' });
    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            state.docName = file.name || 'importado.json';
            state.text = String(reader.result || '');
            state.tab = 'editor';
            showFlash(`Arquivo "${state.docName}" importado.`);
        };
        reader.readAsText(file);
    });
    const importLabel = el('label', { class: 'je-btn je-file-label' }, [
        el('span', { text: 'Importar' }),
        fileInput
    ]);

    const exportBtn = el('button', { type: 'button', class: 'je-btn', text: 'Exportar' });
    exportBtn.addEventListener('click', () => openExportModal(`Exportar: ${state.docName}`, state.text));

    const saveBtn = el('button', { type: 'button', class: 'je-btn je-btn-accent', text: 'Salvar' });
    saveBtn.addEventListener('click', openSaveModal);

    const app = el('div', { class: 'je-app' }, [
        el('div', { class: 'je-topbar' }, [
            el('div', { class: 'je-tabs' }, tabs),
            el('div', { class: 'je-actions' }, [importLabel, exportBtn, saveBtn])
        ])
    ]);

    if (state.tab === 'editor') renderEditorTab(app);
    else if (state.tab === 'compare') renderCompareTab(app);
    else renderHistoryTab(app);

    root.replaceChildren(app);
}

let initialized = false;
async function initPlugin() {
    if (initialized) return;
    initialized = true;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && Array.isArray(saved.history)) {
            state.history = saved.history;
        } else {
            await persistHistory();
        }
    } catch {
        // fallback to default sample
    }
    render();
}

document.addEventListener('pluggeding:init', initPlugin);
if (window.pluggeding?.initialized) initPlugin();
