const STORAGE_KEY = 'diff_v1';

const SAMPLE_LEFT = `// Configuração do Servidor
const CONFIG = {
  porta: 3000,
  modo: "desenvolvimento",
  cacheAtivo: false,
  tentativasMaximas: 3
};

function iniciar(opcoes) {
  console.log("Iniciando aplicação...");
  return opcoes.porta;
}

export { CONFIG, iniciar };`;

const SAMPLE_RIGHT = `// Configuração do Servidor (Produção)
const CONFIG = {
  porta: 8080,
  modo: "producao",
  cacheAtivo: true,
  compressao: "gzip",
  tentativasMaximas: 5
};

function iniciar(opcoes) {
  console.log("Servidor pronto na porta", opcoes.porta);
  return opcoes.porta;
}

export { CONFIG, iniciar };`;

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

function hasFilesTextPerm() {
    return Boolean(window.pluggeding?.granted?.includes('files:text'));
}

function copyText(text) {
    let ok = false;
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
        ok = document.execCommand('copy');
    } catch {
        ok = false;
    }
    ta.remove();
    if (!ok && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
        return true;
    }
    return ok;
}

function splitLines(text) {
    return String(text || '').replace(/\r\n/g, '\n').split('\n');
}

function normalizeLine(line, opts) {
    let out = line;
    if (opts.ignoreWhitespace) out = out.replace(/\s+/g, ' ').trim();
    if (opts.ignoreCase) out = out.toLowerCase();
    return out;
}

// Line-level LCS diff with prefix/suffix trimming for fast execution
function computeLineDiff(leftText, rightText, opts) {
    const a = splitLines(leftText);
    const b = splitLines(rightText);

    let start = 0;
    while (start < a.length && start < b.length && normalizeLine(a[start], opts) === normalizeLine(b[start], opts)) {
        start++;
    }
    let endA = a.length - 1;
    let endB = b.length - 1;
    while (endA >= start && endB >= start && normalizeLine(a[endA], opts) === normalizeLine(b[endB], opts)) {
        endA--;
        endB--;
    }

    const midA = a.slice(start, endA + 1);
    const midB = b.slice(start, endB + 1);
    const m = midA.length;
    const n = midB.length;

    const ops = [];
    for (let i = 0; i < start; i++) {
        ops.push({ type: 'eq', leftLn: i + 1, rightLn: i + 1, left: a[i], right: b[i] });
    }

    if (m * n <= 250000) {
        const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
        for (let i = m - 1; i >= 0; i--) {
            const normA = normalizeLine(midA[i], opts);
            for (let j = n - 1; j >= 0; j--) {
                if (normA === normalizeLine(midB[j], opts)) {
                    dp[i][j] = 1 + dp[i + 1][j + 1];
                } else {
                    dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
                }
            }
        }
        let i = 0;
        let j = 0;
        while (i < m && j < n) {
            if (normalizeLine(midA[i], opts) === normalizeLine(midB[j], opts)) {
                ops.push({
                    type: 'eq',
                    leftLn: start + i + 1,
                    rightLn: start + j + 1,
                    left: midA[i],
                    right: midB[j]
                });
                i++;
                j++;
            } else if (dp[i + 1][j] >= dp[i][j + 1]) {
                ops.push({ type: 'del', leftLn: start + i + 1, rightLn: null, left: midA[i], right: '' });
                i++;
            } else {
                ops.push({ type: 'add', leftLn: null, rightLn: start + j + 1, left: '', right: midB[j] });
                j++;
            }
        }
        while (i < m) {
            ops.push({ type: 'del', leftLn: start + i + 1, rightLn: null, left: midA[i], right: '' });
            i++;
        }
        while (j < n) {
            ops.push({ type: 'add', leftLn: null, rightLn: start + j + 1, left: '', right: midB[j] });
            j++;
        }
    } else {
        // Large diff fallback: pair line-by-line cleanly without O(N*M) memory spike
        const minLen = Math.min(m, n);
        for (let k = 0; k < minLen; k++) {
            if (normalizeLine(midA[k], opts) === normalizeLine(midB[k], opts)) {
                ops.push({ type: 'eq', leftLn: start + k + 1, rightLn: start + k + 1, left: midA[k], right: midB[k] });
            } else {
                ops.push({ type: 'del', leftLn: start + k + 1, rightLn: null, left: midA[k], right: '' });
                ops.push({ type: 'add', leftLn: null, rightLn: start + k + 1, left: '', right: midB[k] });
            }
        }
        for (let k = minLen; k < m; k++) ops.push({ type: 'del', leftLn: start + k + 1, rightLn: null, left: midA[k], right: '' });
        for (let k = minLen; k < n; k++) ops.push({ type: 'add', leftLn: null, rightLn: start + k + 1, left: '', right: midB[k] });
    }

    const tailOffset = endA + 1;
    const tailOffsetB = endB + 1;
    const tailCount = a.length - tailOffset;
    for (let t = 0; t < tailCount; t++) {
        ops.push({
            type: 'eq',
            leftLn: tailOffset + t + 1,
            rightLn: tailOffsetB + t + 1,
            left: a[tailOffset + t],
            right: b[tailOffsetB + t]
        });
    }

    // Group adjacent del + add blocks into paired modified rows
    const paired = [];
    let idx = 0;
    while (idx < ops.length) {
        if (ops[idx].type === 'eq') {
            paired.push(ops[idx]);
            idx++;
            continue;
        }
        const dels = [];
        const adds = [];
        while (idx < ops.length && ops[idx].type !== 'eq') {
            if (ops[idx].type === 'del') dels.push(ops[idx]);
            else adds.push(ops[idx]);
            idx++;
        }
        const pairsCount = Math.min(dels.length, adds.length);
        for (let p = 0; p < pairsCount; p++) {
            paired.push({
                type: 'mod',
                leftLn: dels[p].leftLn,
                rightLn: adds[p].rightLn,
                left: dels[p].left,
                right: adds[p].right
            });
        }
        for (let p = pairsCount; p < dels.length; p++) paired.push(dels[p]);
        for (let p = pairsCount; p < adds.length; p++) paired.push(adds[p]);
    }

    const stats = { add: 0, del: 0, mod: 0, eq: 0 };
    for (const row of paired) stats[row.type]++;
    return { rows: paired, stats };
}

function buildCharSegments(strA, strB) {
    if (strA.length > 400 || strB.length > 400) {
        return {
            left: [{ text: strA, changed: true }],
            right: [{ text: strB, changed: true }]
        };
    }
    const m = strA.length;
    const n = strB.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
        for (let j = n - 1; j >= 0; j--) {
            dp[i][j] = strA[i] === strB[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
    }
    const leftSegs = [];
    const rightSegs = [];
    const pushSeg = (arr, ch, changed) => {
        if (arr.length && arr[arr.length - 1].changed === changed) arr[arr.length - 1].text += ch;
        else arr.push({ text: ch, changed });
    };
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
        if (strA[i] === strB[j]) {
            pushSeg(leftSegs, strA[i], false);
            pushSeg(rightSegs, strB[j], false);
            i++;
            j++;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
            pushSeg(leftSegs, strA[i], true);
            i++;
        } else {
            pushSeg(rightSegs, strB[j], true);
            j++;
        }
    }
    while (i < m) { pushSeg(leftSegs, strA[i], true); i++; }
    while (j < n) { pushSeg(rightSegs, strB[j], true); j++; }
    return { left: leftSegs, right: rightSegs };
}

function renderCodeLine(container, text, segs, highlightClass) {
    if (!segs) {
        container.textContent = text;
        return;
    }
    for (const seg of segs) {
        if (seg.changed) {
            container.append(el('span', { class: highlightClass, text: seg.text }));
        } else {
            container.append(document.createTextNode(seg.text));
        }
    }
}

function formatUnifiedText(rows, leftLabel, rightLabel) {
    const out = [`--- ${leftLabel}`, `+++ ${rightLabel}`];
    for (const r of rows) {
        if (r.type === 'eq') out.push(`  ${r.left}`);
        else if (r.type === 'del') out.push(`- ${r.left}`);
        else if (r.type === 'add') out.push(`+ ${r.right}`);
        else if (r.type === 'mod') {
            out.push(`- ${r.left}`);
            out.push(`+ ${r.right}`);
        }
    }
    return out.join('\n');
}

let state = {
    tab: 'comparador',
    leftText: SAMPLE_LEFT,
    rightText: SAMPLE_RIGHT,
    leftName: 'servidor.dev.js',
    rightName: 'servidor.prod.js',
    viewMode: 'split',
    ignoreWhitespace: false,
    ignoreCase: false,
    onlyChanges: false,
    favorites: [],
    statusMsg: ''
};

let statusTimer = null;

function showStatus(msg) {
    state.statusMsg = msg;
    const box = document.getElementById('df-status-box');
    if (box) {
        box.textContent = msg;
        box.hidden = !msg;
    }
    if (statusTimer) clearTimeout(statusTimer);
    if (msg) {
        statusTimer = setTimeout(() => {
            state.statusMsg = '';
            const b = document.getElementById('df-status-box');
            if (b) b.hidden = true;
        }, 3200);
    }
}

async function persistData() {
    if (!hasStoragePerm()) return;
    try {
        await window.pluggeding.storage.set(STORAGE_KEY, {
            leftText: state.leftText,
            rightText: state.rightText,
            leftName: state.leftName,
            rightName: state.rightName,
            viewMode: state.viewMode,
            ignoreWhitespace: state.ignoreWhitespace,
            ignoreCase: state.ignoreCase,
            onlyChanges: state.onlyChanges,
            favorites: state.favorites.slice(0, 25)
        });
    } catch {
        // Ignore storage errors if revoked
    }
}

async function loadData() {
    if (!hasStoragePerm()) return;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && typeof saved === 'object') {
            if (typeof saved.leftText === 'string') state.leftText = saved.leftText;
            if (typeof saved.rightText === 'string') state.rightText = saved.rightText;
            if (typeof saved.leftName === 'string') state.leftName = saved.leftName;
            if (typeof saved.rightName === 'string') state.rightName = saved.rightName;
            if (saved.viewMode === 'split' || saved.viewMode === 'unified') state.viewMode = saved.viewMode;
            if (typeof saved.ignoreWhitespace === 'boolean') state.ignoreWhitespace = saved.ignoreWhitespace;
            if (typeof saved.ignoreCase === 'boolean') state.ignoreCase = saved.ignoreCase;
            if (typeof saved.onlyChanges === 'boolean') state.onlyChanges = saved.onlyChanges;
            if (Array.isArray(saved.favorites)) state.favorites = saved.favorites;
        }
    } catch {
        // Ignore storage errors
    }
}

async function pickTextFile(side) {
    if (!hasFilesTextPerm()) {
        showStatus('Permissão opcional "files:text" desativada. Cole o texto diretamente ou ative a permissão.');
        return;
    }
    try {
        const file = await window.pluggeding.files.pickText();
        if (!file) return; // User canceled picker
        if (side === 'left') {
            state.leftText = file.content ?? '';
            state.leftName = file.name || 'arquivo-original.txt';
        } else {
            state.rightText = file.content ?? '';
            state.rightName = file.name || 'arquivo-modificado.txt';
        }
        await persistData();
        render();
        showStatus(`Arquivo "${file.name}" carregado no lado ${side === 'left' ? 'Original' : 'Modificado'}.`);
    } catch (err) {
        showStatus(err?.message || 'Não foi possível importar o arquivo de texto.');
    }
}

function updateDiffOutput() {
    const diffHost = document.getElementById('df-diff-host');
    const statsHost = document.getElementById('df-stats-host');
    if (!diffHost || !statsHost) return;

    const { rows, stats } = computeLineDiff(state.leftText, state.rightText, {
        ignoreWhitespace: state.ignoreWhitespace,
        ignoreCase: state.ignoreCase
    });

    statsHost.textContent = '';
    statsHost.append(
        el('span', { class: 'df-stat df-stat-add', text: `+${stats.add} adicionadas` }),
        el('span', { class: 'df-stat df-stat-del', text: `-${stats.del} removidas` }),
        el('span', { class: 'df-stat df-stat-mod', text: `~${stats.mod} modificadas` }),
        el('span', { class: 'df-stat df-stat-eq', text: `=${stats.eq} iguais` })
    );

    const visibleRows = state.onlyChanges ? rows.filter((r) => r.type !== 'eq') : rows;
    diffHost.textContent = '';

    if (!visibleRows.length) {
        diffHost.append(el('div', {
            class: 'df-empty',
            text: state.onlyChanges ? 'Os textos comparados são idênticos com os filtros atuais.' : 'Nenhum conteúdo para exibir.'
        }));
        return;
    }

    if (state.viewMode === 'split') {
        const splitWrap = el('div', { class: 'df-split-wrap' });
        const leftPane = el('div', { class: 'df-pane' });
        const rightPane = el('div', { class: 'df-pane' });

        for (const r of visibleRows) {
            let charSegs = null;
            if (r.type === 'mod') charSegs = buildCharSegments(r.left, r.right);

            // Left side row
            let lClass = 'df-row';
            let lSign = ' ';
            if (r.type === 'del') { lClass += ' df-row-del'; lSign = '-'; }
            else if (r.type === 'mod') { lClass += ' df-row-mod-left'; lSign = '~'; }
            else if (r.type === 'add') { lClass += ' df-row-empty'; lSign = ' '; }

            const lCode = el('div', { class: 'df-code' });
            renderCodeLine(lCode, r.left, charSegs ? charSegs.left : null, 'df-char-del');
            leftPane.append(el('div', { class: lClass }, [
                el('div', { class: 'df-ln', text: r.leftLn ? String(r.leftLn) : '' }),
                el('div', { class: 'df-sign', text: lSign }),
                lCode
            ]));

            // Right side row
            let rClass = 'df-row';
            let rSign = ' ';
            if (r.type === 'add') { rClass += ' df-row-add'; rSign = '+'; }
            else if (r.type === 'mod') { rClass += ' df-row-mod-right'; rSign = '~'; }
            else if (r.type === 'del') { rClass += ' df-row-empty'; rSign = ' '; }

            const rCode = el('div', { class: 'df-code' });
            renderCodeLine(rCode, r.right, charSegs ? charSegs.right : null, 'df-char-add');
            rightPane.append(el('div', { class: rClass }, [
                el('div', { class: 'df-ln', text: r.rightLn ? String(r.rightLn) : '' }),
                el('div', { class: 'df-sign', text: rSign }),
                rCode
            ]));
        }

        // Synchronized scrolling between panes
        let syncing = false;
        leftPane.addEventListener('scroll', () => {
            if (syncing) return;
            syncing = true;
            rightPane.scrollTop = leftPane.scrollTop;
            rightPane.scrollLeft = leftPane.scrollLeft;
            syncing = false;
        });
        rightPane.addEventListener('scroll', () => {
            if (syncing) return;
            syncing = true;
            leftPane.scrollTop = rightPane.scrollTop;
            leftPane.scrollLeft = rightPane.scrollLeft;
            syncing = false;
        });

        splitWrap.append(leftPane, rightPane);
        diffHost.append(splitWrap);
    } else {
        const uniPane = el('div', { class: 'df-pane-unified' });
        for (const r of visibleRows) {
            if (r.type === 'eq') {
                uniPane.append(el('div', { class: 'df-row' }, [
                    el('div', { class: 'df-ln', text: String(r.leftLn) }),
                    el('div', { class: 'df-ln', text: String(r.rightLn) }),
                    el('div', { class: 'df-sign', text: ' ' }),
                    el('div', { class: 'df-code', text: r.left })
                ]));
            } else if (r.type === 'del') {
                uniPane.append(el('div', { class: 'df-row df-row-del' }, [
                    el('div', { class: 'df-ln', text: String(r.leftLn) }),
                    el('div', { class: 'df-ln', text: '' }),
                    el('div', { class: 'df-sign', text: '-' }),
                    el('div', { class: 'df-code', text: r.left })
                ]));
            } else if (r.type === 'add') {
                uniPane.append(el('div', { class: 'df-row df-row-add' }, [
                    el('div', { class: 'df-ln', text: '' }),
                    el('div', { class: 'df-ln', text: String(r.rightLn) }),
                    el('div', { class: 'df-sign', text: '+' }),
                    el('div', { class: 'df-code', text: r.right })
                ]));
            } else if (r.type === 'mod') {
                const segs = buildCharSegments(r.left, r.right);
                const delCode = el('div', { class: 'df-code' });
                renderCodeLine(delCode, r.left, segs.left, 'df-char-del');
                uniPane.append(el('div', { class: 'df-row df-row-del' }, [
                    el('div', { class: 'df-ln', text: String(r.leftLn) }),
                    el('div', { class: 'df-ln', text: '' }),
                    el('div', { class: 'df-sign', text: '-' }),
                    delCode
                ]));
                const addCode = el('div', { class: 'df-code' });
                renderCodeLine(addCode, r.right, segs.right, 'df-char-add');
                uniPane.append(el('div', { class: 'df-row df-row-add' }, [
                    el('div', { class: 'df-ln', text: '' }),
                    el('div', { class: 'df-ln', text: String(r.rightLn) }),
                    el('div', { class: 'df-sign', text: '+' }),
                    addCode
                ]));
            }
        }
        diffHost.append(uniPane);
    }
}

function renderComparatorTab(main) {
    const canPick = hasFilesTextPerm();

    const editors = el('div', { class: 'df-editors' });

    // Left editor
    const leftCard = el('div', { class: 'df-card' });
    const leftImport = el('button', { type: 'button', class: 'df-btn df-btn-sm', text: 'Importar arquivo' });
    leftImport.disabled = !canPick;
    leftImport.addEventListener('click', () => pickTextFile('left'));

    const leftTa = el('textarea', { class: 'df-textarea', placeholder: 'Cole ou digite o texto original aqui...' });
    leftTa.value = state.leftText;
    leftTa.addEventListener('input', (e) => {
        state.leftText = e.target.value;
        updateDiffOutput();
        persistData();
    });

    leftCard.append(
        el('div', { class: 'df-card-head' }, [
            el('div', { class: 'df-toolbar-group' }, [
                el('span', { class: 'df-card-title', text: 'Original (A)' }),
                el('span', { class: 'df-file-badge', text: state.leftName })
            ]),
            leftImport
        ]),
        leftTa
    );

    // Right editor
    const rightCard = el('div', { class: 'df-card' });
    const rightImport = el('button', { type: 'button', class: 'df-btn df-btn-sm', text: 'Importar arquivo' });
    rightImport.disabled = !canPick;
    rightImport.addEventListener('click', () => pickTextFile('right'));

    const rightTa = el('textarea', { class: 'df-textarea', placeholder: 'Cole ou digite o texto modificado aqui...' });
    rightTa.value = state.rightText;
    rightTa.addEventListener('input', (e) => {
        state.rightText = e.target.value;
        updateDiffOutput();
        persistData();
    });

    rightCard.append(
        el('div', { class: 'df-card-head' }, [
            el('div', { class: 'df-toolbar-group' }, [
                el('span', { class: 'df-card-title', text: 'Modificado (B)' }),
                el('span', { class: 'df-file-badge', text: state.rightName })
            ]),
            rightImport
        ]),
        rightTa
    );

    editors.append(leftCard, rightCard);

    if (!canPick) {
        main.append(el('div', {
            class: 'df-notice',
            text: 'Permissão opcional "files:text" está desativada. Cole ou edite os textos manualmente nos painéis abaixo, ou ative a permissão para importar arquivos.'
        }));
    }

    // Options & Stats bar
    const optBar = el('div', { class: 'df-options-bar' });
    const leftOpts = el('div', { class: 'df-toolbar-group' });

    const splitBtn = el('button', { type: 'button', class: `df-tab${state.viewMode === 'split' ? ' active' : ''}`, text: 'Lado a lado' });
    splitBtn.addEventListener('click', () => { state.viewMode = 'split'; persistData(); render(); });

    const uniBtn = el('button', { type: 'button', class: `df-tab${state.viewMode === 'unified' ? ' active' : ''}`, text: 'Unificado' });
    uniBtn.addEventListener('click', () => { state.viewMode = 'unified'; persistData(); render(); });

    const wsChk = el('input', { type: 'checkbox' });
    wsChk.checked = state.ignoreWhitespace;
    wsChk.addEventListener('change', (e) => { state.ignoreWhitespace = e.target.checked; updateDiffOutput(); persistData(); });

    const caseChk = el('input', { type: 'checkbox' });
    caseChk.checked = state.ignoreCase;
    caseChk.addEventListener('change', (e) => { state.ignoreCase = e.target.checked; updateDiffOutput(); persistData(); });

    const chgChk = el('input', { type: 'checkbox' });
    chgChk.checked = state.onlyChanges;
    chgChk.addEventListener('change', (e) => { state.onlyChanges = e.target.checked; updateDiffOutput(); persistData(); });

    leftOpts.append(
        splitBtn,
        uniBtn,
        el('label', { class: 'df-check' }, [wsChk, document.createTextNode('Ignorar espaços')]),
        el('label', { class: 'df-check' }, [caseChk, document.createTextNode('Ignorar maiúsc./minúsc.')]),
        el('label', { class: 'df-check' }, [chgChk, document.createTextNode('Somente alterações')])
    );

    const statsHost = el('div', { id: 'df-stats-host', class: 'df-stats' });
    optBar.append(leftOpts, statsHost);

    // Actions row
    const actionsBar = el('div', { class: 'df-topbar' });
    const actLeft = el('div', { class: 'df-toolbar-group' });
    const actRight = el('div', { class: 'df-toolbar-group' });

    const swapBtn = el('button', { type: 'button', class: 'df-btn', text: 'Trocar lados (⇄)' });
    swapBtn.addEventListener('click', () => {
        [state.leftText, state.rightText] = [state.rightText, state.leftText];
        [state.leftName, state.rightName] = [state.rightName, state.leftName];
        persistData();
        render();
    });

    const sampleBtn = el('button', { type: 'button', class: 'df-btn', text: 'Carregar exemplo' });
    sampleBtn.addEventListener('click', () => {
        state.leftText = SAMPLE_LEFT;
        state.rightText = SAMPLE_RIGHT;
        state.leftName = 'servidor.dev.js';
        state.rightName = 'servidor.prod.js';
        persistData();
        render();
    });

    const clearBtn = el('button', { type: 'button', class: 'df-btn df-btn-danger', text: 'Limpar' });
    clearBtn.addEventListener('click', () => {
        state.leftText = '';
        state.rightText = '';
        state.leftName = 'original.txt';
        state.rightName = 'modificado.txt';
        persistData();
        render();
    });

    const copyBtn = el('button', { type: 'button', class: 'df-btn', text: 'Copiar diff' });
    copyBtn.addEventListener('click', () => {
        const { rows } = computeLineDiff(state.leftText, state.rightText, {
            ignoreWhitespace: state.ignoreWhitespace,
            ignoreCase: state.ignoreCase
        });
        copyText(formatUnifiedText(rows, state.leftName, state.rightName));
        showStatus('Resultado do diff copiado para a área de transferência.');
    });

    const favTitleInput = el('input', {
        class: 'df-input-inline',
        placeholder: 'Título da comparação (opcional)'
    });

    const saveFavBtn = el('button', { type: 'button', class: 'df-btn df-btn-primary', text: 'Salvar favorito' });
    saveFavBtn.addEventListener('click', () => {
        const title = favTitleInput.value.trim() || `${state.leftName} ↔ ${state.rightName}`;
        const { stats } = computeLineDiff(state.leftText, state.rightText, {
            ignoreWhitespace: state.ignoreWhitespace,
            ignoreCase: state.ignoreCase
        });
        state.favorites.unshift({
            id: uid(),
            title,
            leftName: state.leftName,
            rightName: state.rightName,
            leftText: state.leftText,
            rightText: state.rightText,
            summary: `+${stats.add} / -${stats.del} / ~${stats.mod}`,
            savedAt: new Date().toLocaleString('pt-BR')
        });
        state.favorites = state.favorites.slice(0, 25);
        favTitleInput.value = '';
        persistData();
        render();
        showStatus(hasStoragePerm() ? 'Comparação salva nos favoritos locais.' : 'Comparação salva nos favoritos desta sessão.');
    });

    actLeft.append(swapBtn, sampleBtn, clearBtn, copyBtn);
    actRight.append(favTitleInput, saveFavBtn);
    actionsBar.append(actLeft, actRight);

    const diffHost = el('div', { id: 'df-diff-host', class: 'df-diff-box' });
    main.append(editors, actionsBar, optBar, diffHost);
    updateDiffOutput();
}

function renderFavoritesTab(main) {
    if (!state.favorites.length) {
        main.append(el('div', {
            class: 'df-empty',
            text: 'Nenhuma comparação salva nos favoritos ainda. Use "Salvar favorito" na aba Comparador.'
        }));
        return;
    }

    const list = el('div', { class: 'df-fav-list' });
    for (const fav of state.favorites) {
        const item = el('div', { class: 'df-fav-item' });
        const info = el('div', {}, [
            el('div', { class: 'df-fav-title', text: fav.title }),
            el('div', { class: 'df-fav-meta', text: `${fav.leftName} ↔ ${fav.rightName} • ${fav.summary} • ${fav.savedAt}` })
        ]);
        const btns = el('div', { class: 'df-toolbar-group' });

        const openBtn = el('button', { type: 'button', class: 'df-btn df-btn-primary df-btn-sm', text: 'Abrir' });
        openBtn.addEventListener('click', () => {
            state.leftText = fav.leftText;
            state.rightText = fav.rightText;
            state.leftName = fav.leftName || 'original.txt';
            state.rightName = fav.rightName || 'modificado.txt';
            state.tab = 'comparador';
            persistData();
            render();
        });

        const delBtn = el('button', { type: 'button', class: 'df-btn df-btn-danger df-btn-sm', text: 'Excluir' });
        delBtn.addEventListener('click', () => {
            state.favorites = state.favorites.filter((f) => f.id !== fav.id);
            persistData();
            render();
        });

        btns.append(openBtn, delBtn);
        item.append(info, btns);
        list.append(item);
    }

    main.append(list);
}

function render() {
    const root = getRoot();
    root.textContent = '';

    const app = el('div', { class: 'df-app' });
    const topbar = el('div', { class: 'df-topbar' });
    const tabs = el('div', { class: 'df-tabs' });

    const compTab = el('button', { type: 'button', class: `df-tab${state.tab === 'comparador' ? ' active' : ''}`, text: 'Comparador' });
    compTab.addEventListener('click', () => { state.tab = 'comparador'; render(); });

    const favTab = el('button', { type: 'button', class: `df-tab${state.tab === 'favoritos' ? ' active' : ''}`, text: `Favoritos (${state.favorites.length})` });
    favTab.addEventListener('click', () => { state.tab = 'favoritos'; render(); });

    tabs.append(compTab, favTab);
    topbar.append(tabs);
    app.append(topbar);

    if (!hasStoragePerm()) {
        app.append(el('div', {
            class: 'df-notice',
            text: 'Modo sem persistência: a permissão opcional "storage:local" está desativada. Favoritos e preferências ficam salvos apenas durante esta sessão.'
        }));
    }

    const statusBox = el('div', { id: 'df-status-box', class: 'df-status', text: state.statusMsg });
    statusBox.hidden = !state.statusMsg;
    app.append(statusBox);

    const main = el('div');
    if (state.tab === 'comparador') renderComparatorTab(main);
    else renderFavoritesTab(main);

    app.append(main);
    root.append(app);
}

let initialized = false;
async function init() {
    if (initialized) return;
    initialized = true;
    await loadData();
    render();
}

document.addEventListener('pluggeding:init', init);
document.addEventListener('pluggeding:permissions-updated', async () => {
    await loadData();
    render();
});

if (window.pluggeding?.initialized) {
    init();
}
