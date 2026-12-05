const STORAGE_KEY = 'md_docs_v1';

const SAMPLE_MD = `# Guia Rápido de Markdown

Escreva com **negrito**, *itálico*, \`código inline\` ou [links seguros](https://pluggeding.org).

> Dica: alterne entre os modos **Edição**, **Dividido** e **Visualização** na barra superior.

## Lista de recursos

- Preview renderizado em tempo real
- Realce de sintaxe e numeração de linhas
- Localizar e substituir termos
- Suporte a tabelas e blocos de código

| Recurso | Atalho / Botão | Status |
| :--- | :--- | :--- |
| Títulos | H1, H2, H3 | Ativo |
| Tabelas | Botão Tabela | Ativo |
| Exportação | .md / .txt | SDK |

\`\`\`javascript
function saudacao(nome) {
  return \`Olá, \${nome}!\`;
}
\`\`\`
`;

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

const state = {
    docs: [{ id: uid(), title: 'Documento Inicial.md', content: SAMPLE_MD, updatedAt: Date.now() }],
    activeId: null,
    mode: 'split', // 'edit' | 'split' | 'preview'
    splitPct: 50,
    showFind: false,
    findQuery: '',
    replaceQuery: '',
    notice: '',
    noticeWarn: false,
    saveStatus: 'Salvo'
};

let saveTimer = null;

function activeDoc() {
    let d = state.docs.find(x => x.id === state.activeId);
    if (!d && state.docs.length) {
        d = state.docs[0];
        state.activeId = d.id;
    }
    return d || null;
}

async function persistNow() {
    try {
        await window.pluggeding.storage.set(STORAGE_KEY, {
            docs: state.docs,
            activeId: state.activeId,
            splitPct: state.splitPct
        });
        state.saveStatus = `Salvo automaticamente (${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })})`;
    } catch {
        state.saveStatus = 'Erro ao salvar';
    }
    const statusEl = document.querySelector('.md-save-state');
    if (statusEl) statusEl.textContent = state.saveStatus;
}

function schedulePersist() {
    state.saveStatus = 'Salvando...';
    const statusEl = document.querySelector('.md-save-state');
    if (statusEl) statusEl.textContent = state.saveStatus;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistNow, 450);
}

function setNotice(msg, warn = false) {
    state.notice = msg;
    state.noticeWarn = warn;
    render();
}

function isSafeUrl(url, allowDataImage = false) {
    const trimmed = String(url || '').trim();
    if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed) || trimmed.startsWith('#')) return true;
    if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);/i.test(trimmed)) return true;
    return false;
}

function appendInlineMarkdown(parent, text) {
    const pattern = /(\!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|\*([^*]+)\*|_([^_]+)_)/g;
    let last = 0;
    let m;

    while ((m = pattern.exec(text)) !== null) {
        if (m.index > last) {
            parent.append(document.createTextNode(text.slice(last, m.index)));
        }
        if (m[2] !== undefined && m[3] !== undefined) {
            const url = m[3].trim();
            if (isSafeUrl(url, true)) {
                parent.append(el('img', { src: url, alt: m[2] }));
            } else {
                parent.append(document.createTextNode(m[0]));
            }
        } else if (m[4] !== undefined && m[5] !== undefined) {
            const url = m[5].trim();
            if (isSafeUrl(url, false)) {
                const a = el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: m[4] });
                parent.append(a);
            } else {
                parent.append(document.createTextNode(m[4]));
            }
        } else if (m[6] !== undefined) {
            parent.append(el('code', { text: m[6] }));
        } else if (m[7] !== undefined || m[8] !== undefined) {
            const strong = el('strong');
            appendInlineMarkdown(strong, m[7] ?? m[8]);
            parent.append(strong);
        } else if (m[9] !== undefined) {
            const del = el('del');
            appendInlineMarkdown(del, m[9]);
            parent.append(del);
        } else if (m[10] !== undefined || m[11] !== undefined) {
            const em = el('em');
            appendInlineMarkdown(em, m[10] ?? m[11]);
            parent.append(em);
        }
        last = pattern.lastIndex;
    }

    if (last < text.length) {
        parent.append(document.createTextNode(text.slice(last)));
    }
}

function renderMarkdownToDom(container, mdText) {
    const frag = document.createDocumentFragment();
    const lines = mdText.replace(/\r\n/g, '\n').split('\n');
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];

        if (!line.trim()) {
            i++;
            continue;
        }

        // Fenced code block
        if (/^```/.test(line.trim())) {
            const lang = line.trim().slice(3).trim();
            const buf = [];
            i++;
            while (i < lines.length && !/^```/.test(lines[i].trim())) {
                buf.push(lines[i]);
                i++;
            }
            if (i < lines.length) i++;
            const codeEl = el('code', { text: buf.join('\n') });
            if (lang) codeEl.setAttribute('data-lang', lang);
            frag.append(el('pre', {}, [codeEl]));
            continue;
        }

        // Horizontal rule
        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
            frag.append(el('hr'));
            i++;
            continue;
        }

        // Heading
        const hMatch = /^(#{1,6})\s+(.*)$/.exec(line);
        if (hMatch) {
            const h = el(`h${hMatch[1].length}`);
            appendInlineMarkdown(h, hMatch[2]);
            frag.append(h);
            i++;
            continue;
        }

        // Table
        if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
            const splitRow = (r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
            const headers = splitRow(line);
            i += 2;
            const thead = el('thead', {}, [
                el('tr', {}, headers.map(h => {
                    const th = el('th');
                    appendInlineMarkdown(th, h);
                    return th;
                }))
            ]);
            const tbody = el('tbody');
            while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
                const cells = splitRow(lines[i]);
                const tr = el('tr', {}, headers.map((_, idx) => {
                    const td = el('td');
                    appendInlineMarkdown(td, cells[idx] ?? '');
                    return td;
                }));
                tbody.append(tr);
                i++;
            }
            frag.append(el('table', {}, [thead, tbody]));
            continue;
        }

        // Blockquote
        if (/^>\s?/.test(line)) {
            const qLines = [];
            while (i < lines.length && /^>\s?/.test(lines[i])) {
                qLines.push(lines[i].replace(/^>\s?/, ''));
                i++;
            }
            const bq = el('blockquote');
            qLines.forEach((ql, idx) => {
                if (idx > 0) bq.append(el('br'));
                appendInlineMarkdown(bq, ql);
            });
            frag.append(bq);
            continue;
        }

        // Unordered list
        if (/^\s*[-*+]\s+/.test(line)) {
            const ul = el('ul');
            while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
                const li = el('li');
                appendInlineMarkdown(li, lines[i].replace(/^\s*[-*+]\s+/, ''));
                ul.append(li);
                i++;
            }
            frag.append(ul);
            continue;
        }

        // Ordered list
        if (/^\s*\d+\.\s+/.test(line)) {
            const ol = el('ol');
            while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
                const li = el('li');
                appendInlineMarkdown(li, lines[i].replace(/^\s*\d+\.\s+/, ''));
                ol.append(li);
                i++;
            }
            frag.append(ol);
            continue;
        }

        // Paragraph
        const pLines = [];
        while (
            i < lines.length &&
            lines[i].trim() !== '' &&
            !/^(#{1,6}\s|```|>\s?|\s*[-*+]\s+|\s*\d+\.\s+|\s*-{3,}\s*$)/.test(lines[i])
        ) {
            pLines.push(lines[i]);
            i++;
        }
        const p = el('p');
        pLines.forEach((pl, idx) => {
            if (idx > 0) p.append(el('br'));
            appendInlineMarkdown(p, pl);
        });
        frag.append(p);
    }

    container.replaceChildren(frag);
}

function renderHighlightedMarkdown(preNode, text) {
    const frag = document.createDocumentFragment();
    const lines = text.split('\n');
    let inFence = false;

    lines.forEach((line, idx) => {
        if (idx > 0) frag.append(document.createTextNode('\n'));
        if (/^```/.test(line.trim())) {
            inFence = !inFence;
            frag.append(el('span', { class: 'mk-code', text: line }));
            return;
        }
        if (inFence) {
            frag.append(el('span', { class: 'mk-code', text: line }));
            return;
        }
        if (/^#{1,6}\s/.test(line)) {
            frag.append(el('span', { class: 'mk-h', text: line }));
            return;
        }
        if (/^>/.test(line)) {
            frag.append(el('span', { class: 'mk-q', text: line }));
            return;
        }

        const regex = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*]+\*|`[^`]+`|!?\[[^\]]*\]\([^)]*\)|^\s*(?:[-*+]|\d+\.)\s)/g;
        let last = 0;
        let m;
        while ((m = regex.exec(line)) !== null) {
            if (m.index > last) frag.append(document.createTextNode(line.slice(last, m.index)));
            const tok = m[0];
            let cls = 'mk-b';
            if (tok.startsWith('`')) cls = 'mk-code';
            else if (tok.startsWith('[') || tok.startsWith('![')) cls = 'mk-link';
            else if (/^\s*(?:[-*+]|\d+\.)\s$/.test(tok)) cls = 'mk-list';
            else if (tok.startsWith('*') && !tok.startsWith('**')) cls = 'mk-i';
            frag.append(el('span', { class: cls, text: tok }));
            last = regex.lastIndex;
        }
        if (last < line.length) frag.append(document.createTextNode(line.slice(last)));
    });
    if (text.endsWith('\n')) frag.append(document.createTextNode(' '));
    preNode.replaceChildren(frag);
}

function insertSnippet(before, after = '', placeholder = '') {
    const ta = document.querySelector('.md-textarea');
    const doc = activeDoc();
    if (!ta || !doc) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = doc.content.slice(start, end) || placeholder;
    const inserted = `${before}${selected}${after}`;
    doc.content = doc.content.slice(0, start) + inserted + doc.content.slice(end);
    doc.updatedAt = Date.now();
    ta.value = doc.content;
    ta.focus();
    ta.setSelectionRange(start + before.length, start + before.length + selected.length);
    ta.dispatchEvent(new Event('input'));
    schedulePersist();
}

function countMetrics(text) {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const chars = text.length;
    const lines = text.split('\n').length;
    return { words, chars, lines };
}

function render() {
    const root = getRoot();
    const doc = activeDoc();
    if (!doc) return;

    const docSel = el('select', { class: 'md-select' }, state.docs.map(d => {
        const opt = el('option', { value: d.id, text: d.title });
        if (d.id === doc.id) opt.selected = true;
        return opt;
    }));
    docSel.addEventListener('change', () => {
        state.activeId = docSel.value;
        persistNow();
        render();
    });

    const titleIn = el('input', { type: 'text', class: 'md-input', value: doc.title, placeholder: 'Nome do documento' });
    titleIn.addEventListener('change', () => {
        doc.title = titleIn.value.trim() || 'Sem título.md';
        persistNow();
        render();
    });

    const newDocBtn = el('button', { type: 'button', class: 'md-btn', text: '+ Novo' });
    newDocBtn.addEventListener('click', async () => {
        const nd = { id: uid(), title: `Documento ${state.docs.length + 1}.md`, content: `# Novo documento\n\nComece a escrever aqui...`, updatedAt: Date.now() };
        state.docs.unshift(nd);
        state.activeId = nd.id;
        await persistNow();
        render();
    });

    const delDocBtn = el('button', { type: 'button', class: 'md-btn md-btn-danger', text: 'Excluir' });
    delDocBtn.disabled = state.docs.length <= 1;
    delDocBtn.addEventListener('click', async () => {
        if (state.docs.length <= 1) return;
        state.docs = state.docs.filter(d => d.id !== doc.id);
        state.activeId = state.docs[0].id;
        await persistNow();
        render();
    });

    const openFileBtn = el('button', { type: 'button', class: 'md-btn', text: 'Abrir arquivo' });
    openFileBtn.addEventListener('click', async () => {
        if (!window.pluggeding?.granted?.includes('files:text')) {
            setNotice('Permissão opcional "files:text" desativada. Ative-a nos detalhes do aplicativo para abrir arquivos do dispositivo.', true);
            return;
        }
        try {
            const file = await window.pluggeding.files.pickText();
            if (!file) return;
            const nd = { id: uid(), title: file.name || 'Importado.md', content: file.content || '', updatedAt: Date.now() };
            state.docs.unshift(nd);
            state.activeId = nd.id;
            await persistNow();
            setNotice(`Arquivo "${nd.title}" aberto no editor.`, false);
        } catch (err) {
            setNotice(err?.message || 'Não foi possível abrir o arquivo.', true);
        }
    });

    const exportMdBtn = el('button', { type: 'button', class: 'md-btn md-btn-primary', text: 'Exportar .md' });
    const exportTxtBtn = el('button', { type: 'button', class: 'md-btn', text: 'Exportar .txt' });

    const handleDownload = async (ext, mime) => {
        if (!window.pluggeding?.granted?.includes('files:download')) {
            setNotice('Permissão opcional "files:download" desativada. Ative-a nos detalhes do aplicativo para exportar arquivos.', true);
            return;
        }
        try {
            const base = doc.title.replace(/\.(md|markdown|txt)$/i, '');
            await window.pluggeding.files.download(`${base}.${ext}`, doc.content, mime);
            setNotice(`Documento exportado como ${base}.${ext}.`, false);
        } catch (err) {
            setNotice(err?.message || 'Erro ao exportar documento.', true);
        }
    };
    exportMdBtn.addEventListener('click', () => handleDownload('md', 'text/markdown;charset=utf-8'));
    exportTxtBtn.addEventListener('click', () => handleDownload('txt', 'text/plain;charset=utf-8'));

    const modeBtns = [
        { id: 'edit', label: 'Edição' },
        { id: 'split', label: 'Dividido' },
        { id: 'preview', label: 'Visualização' }
    ].map(m => {
        const b = el('button', { type: 'button', class: `md-btn md-btn-sm${state.mode === m.id ? ' md-btn-active' : ''}`, text: m.label });
        b.addEventListener('click', () => { state.mode = m.id; render(); });
        return b;
    });

    const findToggleBtn = el('button', {
        type: 'button',
        class: `md-btn md-btn-sm${state.showFind ? ' md-btn-active' : ''}`,
        text: 'Localizar'
    });
    findToggleBtn.addEventListener('click', () => { state.showFind = !state.showFind; render(); });

    const topbar = el('header', { class: 'md-topbar' }, [
        el('div', { class: 'md-row' }, [docSel, titleIn, newDocBtn, delDocBtn]),
        el('div', { class: 'md-row' }, [...modeBtns, findToggleBtn, openFileBtn, exportMdBtn, exportTxtBtn])
    ]);

    const formatActions = [
        ['H1', () => insertSnippet('# ', '', 'Título')],
        ['H2', () => insertSnippet('## ', '', 'Subtítulo')],
        ['H3', () => insertSnippet('### ', '', 'Seção')],
        ['Negrito', () => insertSnippet('**', '**', 'texto')],
        ['Itálico', () => insertSnippet('*', '*', 'texto')],
        ['Lista', () => insertSnippet('- ', '', 'Item da lista')],
        ['1. Lista', () => insertSnippet('1. ', '', 'Item numerado')],
        ['Citação', () => insertSnippet('> ', '', 'Citação')],
        ['Código', () => insertSnippet('\n```\n', '\n```\n', 'código')],
        ['Tabela', () => insertSnippet('\n| Coluna 1 | Coluna 2 |\n| :--- | :--- |\n| Dado 1 | Dado 2 |\n', '', '')],
        ['Link', () => insertSnippet('[', '](https://exemplo.com)', 'texto do link')],
        ['Imagem', () => insertSnippet('![', '](https://exemplo.com/imagem.png)', 'descrição')]
    ].map(([label, fn]) => {
        const b = el('button', { type: 'button', class: 'md-btn md-btn-sm', text: label });
        b.addEventListener('click', fn);
        return b;
    });

    const toolbar = el('div', { class: 'md-toolbar' }, formatActions);

    const children = [topbar, toolbar];

    if (state.notice) {
        const dismiss = el('button', { type: 'button', class: 'md-btn md-btn-sm', text: '✕' });
        dismiss.addEventListener('click', () => { state.notice = ''; render(); });
        const noticeBar = el('div', { class: `md-notice${state.noticeWarn ? ' warn' : ''}` }, [
            el('span', { text: state.notice }),
            dismiss
        ]);
        noticeBar.style.display = 'flex';
        noticeBar.style.justifyContent = 'space-between';
        noticeBar.style.alignItems = 'center';
        children.push(noticeBar);
    }

    if (state.showFind) {
        const findIn = el('input', { type: 'text', class: 'md-input', value: state.findQuery, placeholder: 'Localizar...' });
        const replIn = el('input', { type: 'text', class: 'md-input', value: state.replaceQuery, placeholder: 'Substituir por...' });
        findIn.addEventListener('input', () => { state.findQuery = findIn.value; });
        replIn.addEventListener('input', () => { state.replaceQuery = replIn.value; });

        const findNext = el('button', { type: 'button', class: 'md-btn md-btn-sm', text: 'Próximo' });
        findNext.addEventListener('click', () => {
            const ta = document.querySelector('.md-textarea');
            if (!ta || !state.findQuery) return;
            const pos = doc.content.indexOf(state.findQuery, ta.selectionEnd);
            const idx = pos >= 0 ? pos : doc.content.indexOf(state.findQuery);
            if (idx >= 0) {
                ta.focus();
                ta.setSelectionRange(idx, idx + state.findQuery.length);
            }
        });

        const replOne = el('button', { type: 'button', class: 'md-btn md-btn-sm', text: 'Substituir' });
        replOne.addEventListener('click', () => {
            const ta = document.querySelector('.md-textarea');
            if (!ta || !state.findQuery) return;
            const sel = doc.content.slice(ta.selectionStart, ta.selectionEnd);
            if (sel === state.findQuery) {
                doc.content = doc.content.slice(0, ta.selectionStart) + state.replaceQuery + doc.content.slice(ta.selectionEnd);
                ta.value = doc.content;
                ta.dispatchEvent(new Event('input'));
                schedulePersist();
            } else {
                findNext.click();
            }
        });

        const replAll = el('button', { type: 'button', class: 'md-btn md-btn-sm', text: 'Substituir tudo' });
        replAll.addEventListener('click', () => {
            if (!state.findQuery) return;
            doc.content = doc.content.split(state.findQuery).join(state.replaceQuery);
            const ta = document.querySelector('.md-textarea');
            if (ta) {
                ta.value = doc.content;
                ta.dispatchEvent(new Event('input'));
            } else {
                render();
            }
            schedulePersist();
        });

        children.push(el('div', { class: 'md-findbar' }, [findIn, replIn, findNext, replOne, replAll]));
    }

    const gutter = el('div', { class: 'md-gutter' });
    const pre = el('pre', { class: 'md-highlight' });
    const textarea = el('textarea', { class: 'md-textarea', spellcheck: 'false' });
    textarea.value = doc.content;
    const preview = el('article', { class: 'md-preview' });

    const metricsSpan = el('span', {});

    const syncEditorContent = () => {
        const linesCount = doc.content.split('\n').length;
        const gFrag = document.createDocumentFragment();
        for (let n = 1; n <= linesCount; n++) {
            gFrag.append(el('div', { text: String(n) }));
        }
        gutter.replaceChildren(gFrag);
        renderHighlightedMarkdown(pre, doc.content);
        renderMarkdownToDom(preview, doc.content);
        const m = countMetrics(doc.content);
        metricsSpan.textContent = `${m.words} palavras • ${m.chars} caracteres • ${m.lines} linhas`;
    };

    syncEditorContent();

    textarea.addEventListener('scroll', () => {
        pre.scrollTop = textarea.scrollTop;
        gutter.scrollTop = textarea.scrollTop;
    });
    textarea.addEventListener('input', () => {
        doc.content = textarea.value;
        doc.updatedAt = Date.now();
        syncEditorContent();
        schedulePersist();
    });

    const editPane = el('div', { class: 'md-pane' }, [
        el('div', { class: 'md-editor-shell' }, [gutter, el('div', { class: 'md-code-stage' }, [pre, textarea])])
    ]);
    const previewPane = el('div', { class: 'md-pane' }, [preview]);

    const split = el('main', { class: 'md-split' });
    if (state.mode === 'edit') {
        editPane.style.width = '100%';
        split.append(editPane);
    } else if (state.mode === 'preview') {
        previewPane.style.width = '100%';
        split.append(previewPane);
    } else {
        editPane.style.width = `${state.splitPct}%`;
        previewPane.style.width = `${100 - state.splitPct}%`;
        const resizer = el('div', { class: 'md-resizer', title: 'Arraste para ajustar os painéis' });
        let dragging = false;
        resizer.addEventListener('pointerdown', (e) => {
            dragging = true;
            resizer.setPointerCapture?.(e.pointerId);
        });
        resizer.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            const rect = split.getBoundingClientRect();
            const pct = Math.max(20, Math.min(80, ((e.clientX - rect.left) / rect.width) * 100));
            state.splitPct = Math.round(pct);
            editPane.style.width = `${state.splitPct}%`;
            previewPane.style.width = `${100 - state.splitPct}%`;
        });
        resizer.addEventListener('pointerup', () => {
            if (dragging) {
                dragging = false;
                schedulePersist();
            }
        });
        split.append(editPane, resizer, previewPane);
    }

    const statusBar = el('footer', { class: 'md-statusbar' }, [
        metricsSpan,
        el('span', { class: 'md-save-state', text: state.saveStatus })
    ]);

    children.push(split, statusBar);
    root.replaceChildren(el('div', { class: 'md-app' }, children));
}

let initialized = false;
async function onInit() {
    if (initialized) return;
    initialized = true;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && Array.isArray(saved.docs) && saved.docs.length) {
            state.docs = saved.docs;
            state.activeId = saved.activeId || saved.docs[0].id;
            if (typeof saved.splitPct === 'number') state.splitPct = saved.splitPct;
        } else {
            state.activeId = state.docs[0].id;
            await persistNow();
        }
    } catch {
        state.activeId = state.docs[0].id;
    }
    render();
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
