const STORAGE_KEY = 'finance_v1';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function currentMonth() {
    return new Date().toISOString().slice(0, 7);
}

function defaultData() {
    const m = currentMonth();
    return {
        categories: [
            { id: 'cat-sal', name: 'Salário', type: 'income', color: '#01875f' },
            { id: 'cat-freela', name: 'Renda Extra', type: 'income', color: '#26a69a' },
            { id: 'cat-moradia', name: 'Moradia', type: 'expense', color: '#1e88e5' },
            { id: 'cat-alim', name: 'Alimentação', type: 'expense', color: '#fb8c00' },
            { id: 'cat-transp', name: 'Transporte', type: 'expense', color: '#8e24aa' },
            { id: 'cat-lazer', name: 'Lazer', type: 'expense', color: '#d81b60' }
        ],
        accounts: [
            { id: 'acc-cc', name: 'Conta Corrente', kind: 'Conta', initial: 1500 },
            { id: 'acc-card', name: 'Cartão de Crédito', kind: 'Cartão', initial: 0 },
            { id: 'acc-cash', name: 'Carteira', kind: 'Dinheiro', initial: 200 }
        ],
        budgets: {
            [`${m}:cat-alim`]: 900,
            [`${m}:cat-transp`]: 400,
            [`${m}:cat-lazer`]: 350
        },
        transactions: [
            { id: uid(), type: 'income', description: 'Salário mensal', amount: 4200, date: `${m}-05`, categoryId: 'cat-sal', accountId: 'acc-cc' },
            { id: uid(), type: 'expense', description: 'Aluguel e condomínio', amount: 1450, date: `${m}-06`, categoryId: 'cat-moradia', accountId: 'acc-cc' },
            { id: uid(), type: 'expense', description: 'Supermercado semanal', amount: 380.5, date: `${m}-08`, categoryId: 'cat-alim', accountId: 'acc-card' },
            { id: uid(), type: 'expense', description: 'Combustível / app', amount: 145, date: `${m}-10`, categoryId: 'cat-transp', accountId: 'acc-card' }
        ]
    };
}

const state = {
    tab: 'overview',
    period: 'month',
    month: currentMonth(),
    filterType: 'all',
    filterCategory: 'all',
    filterAccount: 'all',
    search: '',
    data: defaultData()
};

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

async function persist() {
    await window.pluggeding.storage.set(STORAGE_KEY, state.data);
}

function catById(id) {
    return state.data.categories.find(c => c.id === id) || { name: 'Outros', color: '#5f6368', type: 'expense' };
}

function accById(id) {
    return state.data.accounts.find(a => a.id === id) || { name: 'Conta', kind: 'Conta', initial: 0 };
}

function accountBalance(acc) {
    let bal = Number(acc.initial) || 0;
    for (const tx of state.data.transactions) {
        if (tx.accountId !== acc.id) continue;
        bal += tx.type === 'income' ? tx.amount : -tx.amount;
    }
    return bal;
}

function filteredTransactions() {
    const now = new Date();
    const d30 = new Date(now);
    d30.setDate(d30.getDate() - 30);
    const d30Str = d30.toISOString().slice(0, 10);
    const yearStr = state.month.slice(0, 4);
    const q = state.search.trim().toLowerCase();

    return [...state.data.transactions]
        .filter(tx => {
            if (state.period === 'month' && !tx.date.startsWith(state.month)) return false;
            if (state.period === '30d' && tx.date < d30Str) return false;
            if (state.period === 'year' && !tx.date.startsWith(yearStr)) return false;
            if (state.filterType !== 'all' && tx.type !== state.filterType) return false;
            if (state.filterCategory !== 'all' && tx.categoryId !== state.filterCategory) return false;
            if (state.filterAccount !== 'all' && tx.accountId !== state.filterAccount) return false;
            if (q && !tx.description.toLowerCase().includes(q)) return false;
            return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date));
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
    try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
    ta.remove();
    if (!copied && navigator.clipboard?.writeText) {
        return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
    }
    return Promise.resolve(copied);
}

function csvCell(val) {
    let s = String(val ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
}

const app = el('div', { class: 'fn-app' });
const modalBackdrop = el('div', { class: 'fn-modal-backdrop hidden' });
const modalBox = el('div', { class: 'fn-modal' });
modalBackdrop.append(modalBox);
document.body.append(app, modalBackdrop);

function closeModal() {
    modalBackdrop.classList.add('hidden');
    modalBox.replaceChildren();
}
modalBackdrop.addEventListener('click', e => { if (e.target === modalBackdrop) closeModal(); });

function openTxModal(existing = null) {
    const title = el('h3', { text: existing ? 'Editar movimentação' : 'Nova movimentação' });
    title.style.margin = '0';

    const typeSel = el('select', { class: 'fn-select' }, [
        el('option', { value: 'expense', text: 'Despesa' }),
        el('option', { value: 'income', text: 'Receita' })
    ]);
    typeSel.value = existing?.type || 'expense';

    const descInput = el('input', { type: 'text', class: 'fn-input', value: existing?.description || '', placeholder: 'Ex: Mercado, Salário...' });
    const amountInput = el('input', { type: 'number', class: 'fn-input', step: '0.01', min: '0.01', value: existing ? String(existing.amount) : '' });
    const dateInput = el('input', { type: 'date', class: 'fn-input', value: existing?.date || new Date().toISOString().slice(0, 10) });

    const catSel = el('select', { class: 'fn-select' });
    function fillCategories() {
        const list = state.data.categories.filter(c => c.type === typeSel.value);
        catSel.replaceChildren(...list.map(c => el('option', { value: c.id, text: c.name })));
        if (existing && list.some(c => c.id === existing.categoryId)) catSel.value = existing.categoryId;
    }
    fillCategories();
    typeSel.addEventListener('change', fillCategories);

    const accSel = el('select', { class: 'fn-select' }, state.data.accounts.map(a => el('option', { value: a.id, text: `${a.name} (${a.kind})` })));
    if (existing) accSel.value = existing.accountId;

    const saveBtn = el('button', { type: 'button', class: 'fn-btn fn-btn-primary', text: existing ? 'Salvar' : 'Registrar' });
    const cancelBtn = el('button', { type: 'button', class: 'fn-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', closeModal);

    async function submit() {
        const desc = descInput.value.trim();
        const amount = Number(amountInput.value);
        if (!desc || !Number.isFinite(amount) || amount <= 0 || !dateInput.value) return;
        const payload = {
            id: existing?.id || uid(),
            type: typeSel.value,
            description: desc,
            amount: Math.round(amount * 100) / 100,
            date: dateInput.value,
            categoryId: catSel.value,
            accountId: accSel.value
        };
        if (existing) {
            const idx = state.data.transactions.findIndex(t => t.id === existing.id);
            if (idx >= 0) state.data.transactions[idx] = payload;
        } else {
            state.data.transactions.unshift(payload);
        }
        await persist();
        closeModal();
        render();
    }

    saveBtn.addEventListener('click', submit);
    descInput.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });

    const footer = el('div', { class: 'fn-actions' }, [cancelBtn, saveBtn]);
    footer.style.justifyContent = 'flex-end';

    modalBox.replaceChildren(
        title,
        el('div', { class: 'fn-grid-2' }, [
            el('div', { class: 'fn-field' }, [el('label', { text: 'Tipo' }), typeSel]),
            el('div', { class: 'fn-field' }, [el('label', { text: 'Data' }), dateInput])
        ]),
        el('div', { class: 'fn-field' }, [el('label', { text: 'Descrição' }), descInput]),
        el('div', { class: 'fn-grid-2' }, [
            el('div', { class: 'fn-field' }, [el('label', { text: 'Valor (R$)' }), amountInput]),
            el('div', { class: 'fn-field' }, [el('label', { text: 'Categoria' }), catSel])
        ]),
        el('div', { class: 'fn-field' }, [el('label', { text: 'Conta / Cartão' }), accSel]),
        footer
    );
    modalBackdrop.classList.remove('hidden');
    descInput.focus();
}

function openExportModal(rows) {
    const header = ['Data', 'Tipo', 'Descrição', 'Categoria', 'Conta', 'Valor'].map(csvCell).join(',');
    const lines = rows.map(tx => [
        tx.date,
        tx.type === 'income' ? 'Receita' : 'Despesa',
        tx.description,
        catById(tx.categoryId).name,
        accById(tx.accountId).name,
        tx.amount.toFixed(2)
    ].map(csvCell).join(','));
    const csv = [header, ...lines].join('\n');

    const title = el('h3', { text: `Exportar CSV (${rows.length} movimentações)` });
    title.style.margin = '0';
    const area = el('textarea', { class: 'fn-textarea', rows: '9', readonly: 'true' });
    area.value = csv;
    const status = el('span', { class: 'fn-kpi-label', text: '' });
    const copyBtn = el('button', { type: 'button', class: 'fn-btn fn-btn-primary', text: 'Copiar CSV' });
    const closeBtn = el('button', { type: 'button', class: 'fn-btn', text: 'Fechar' });
    closeBtn.addEventListener('click', closeModal);
    copyBtn.addEventListener('click', async () => {
        const ok = await copyText(csv);
        status.textContent = ok ? 'CSV copiado para a área de transferência!' : 'Selecione o texto acima para copiar.';
    });

    const footer = el('div', { class: 'fn-actions' }, [closeBtn, copyBtn]);
    footer.style.justifyContent = 'flex-end';

    modalBox.replaceChildren(title, area, status, footer);
    modalBackdrop.classList.remove('hidden');
}

function drawMonthlyChart(canvas) {
    const months = [];
    const base = new Date(`${state.month}-01T00:00:00`);
    for (let i = 5; i >= 0; i--) {
        const d = new Date(base.getFullYear(), base.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        let inc = 0;
        let exp = 0;
        for (const tx of state.data.transactions) {
            if (!tx.date.startsWith(ym)) continue;
            if (tx.type === 'income') inc += tx.amount;
            else exp += tx.amount;
        }
        months.push({ label: ym.slice(5) + '/' + ym.slice(2, 4), inc, exp });
    }

    const w = 520;
    const h = 220;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const maxVal = Math.max(100, ...months.flatMap(m => [m.inc, m.exp]));
    const padL = 44, padB = 28, padT = 16, padR = 12;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.strokeStyle = '#e8eaed';
    ctx.fillStyle = '#5f6368';
    ctx.font = '11px system-ui, sans-serif';
    for (let step = 0; step <= 4; step++) {
        const y = padT + (plotH * step) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        const v = Math.round(maxVal * (1 - step / 4));
        ctx.fillText(String(v), 4, y + 4);
    }

    const groupW = plotW / months.length;
    const barW = Math.min(20, groupW * 0.32);
    months.forEach((m, idx) => {
        const cx = padL + idx * groupW + groupW / 2;
        const incH = (m.inc / maxVal) * plotH;
        const expH = (m.exp / maxVal) * plotH;
        ctx.fillStyle = '#01875f';
        ctx.fillRect(cx - barW - 2, padT + plotH - incH, barW, incH);
        ctx.fillStyle = '#e53935';
        ctx.fillRect(cx + 2, padT + plotH - expH, barW, expH);
        ctx.fillStyle = '#5f6368';
        ctx.textAlign = 'center';
        ctx.fillText(m.label, cx, h - 8);
    });
}

function drawCategoryChart(canvas, txs) {
    const expMap = new Map();
    for (const tx of txs) {
        if (tx.type !== 'expense') continue;
        expMap.set(tx.categoryId, (expMap.get(tx.categoryId) || 0) + tx.amount);
    }
    const entries = [...expMap.entries()]
        .map(([id, val]) => ({ cat: catById(id), val }))
        .sort((a, b) => b.val - a.val);

    const w = 420;
    const h = 220;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const total = entries.reduce((s, e) => s + e.val, 0);
    if (!total) {
        ctx.fillStyle = '#5f6368';
        ctx.font = '13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Sem despesas no período.', w / 2, h / 2);
        return entries;
    }

    const cx = 110, cy = 110, r = 74;
    let start = -Math.PI / 2;
    for (const item of entries) {
        const slice = (item.val / total) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, start, start + slice);
        ctx.closePath();
        ctx.fillStyle = item.cat.color;
        ctx.fill();
        start += slice;
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.fillStyle = '#202124';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Despesas', cx, cy - 2);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(brl.format(total), cx, cy + 14);

    let ly = 36;
    ctx.textAlign = 'left';
    entries.slice(0, 6).forEach(item => {
        ctx.fillStyle = item.cat.color;
        ctx.fillRect(214, ly - 9, 10, 10);
        ctx.fillStyle = '#202124';
        ctx.font = '12px system-ui, sans-serif';
        const pct = Math.round((item.val / total) * 100);
        ctx.fillText(`${item.cat.name} (${pct}%)`, 230, ly);
        ly += 26;
    });
    return entries;
}

function renderOverview(txs) {
    const income = txs.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const expense = txs.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    const net = income - expense;
    const totalAccounts = state.data.accounts.reduce((s, a) => s + accountBalance(a), 0);

    const kpis = el('div', { class: 'fn-kpis' }, [
        el('div', { class: 'fn-kpi' }, [
            el('div', { class: 'fn-kpi-label', text: 'Receitas (filtro)' }),
            el('div', { class: 'fn-kpi-val fn-pos', text: brl.format(income) })
        ]),
        el('div', { class: 'fn-kpi' }, [
            el('div', { class: 'fn-kpi-label', text: 'Despesas (filtro)' }),
            el('div', { class: 'fn-kpi-val fn-neg', text: brl.format(expense) })
        ]),
        el('div', { class: 'fn-kpi' }, [
            el('div', { class: 'fn-kpi-label', text: 'Saldo do período' }),
            el('div', { class: `fn-kpi-val ${net >= 0 ? 'fn-pos' : 'fn-neg'}`, text: brl.format(net) })
        ]),
        el('div', { class: 'fn-kpi' }, [
            el('div', { class: 'fn-kpi-label', text: 'Saldo em contas' }),
            el('div', { class: 'fn-kpi-val', text: brl.format(totalAccounts) })
        ])
    ]);

    const barCanvas = el('canvas', { class: 'fn-chart-canvas' });
    const donutCanvas = el('canvas', { class: 'fn-chart-canvas' });
    drawMonthlyChart(barCanvas);
    drawCategoryChart(donutCanvas, txs);

    const charts = el('div', { class: 'fn-grid-2' }, [
        el('section', { class: 'fn-card' }, [
            el('h3', { text: 'Receitas x Despesas (6 meses)' }),
            barCanvas
        ]),
        el('section', { class: 'fn-card' }, [
            el('h3', { text: 'Despesas por categoria' }),
            donutCanvas
        ])
    ]);

    const periodSel = el('select', { class: 'fn-select' }, [
        el('option', { value: 'month', text: 'Mês selecionado' }),
        el('option', { value: '30d', text: 'Últimos 30 dias' }),
        el('option', { value: 'year', text: 'Ano selecionado' }),
        el('option', { value: 'all', text: 'Todo o período' })
    ]);
    periodSel.value = state.period;
    periodSel.addEventListener('change', () => { state.period = periodSel.value; render(); });

    const monthInput = el('input', { type: 'month', class: 'fn-input', value: state.month });
    monthInput.addEventListener('change', () => { if (monthInput.value) { state.month = monthInput.value; render(); } });

    const typeSel = el('select', { class: 'fn-select' }, [
        el('option', { value: 'all', text: 'Todos os tipos' }),
        el('option', { value: 'income', text: 'Receitas' }),
        el('option', { value: 'expense', text: 'Despesas' })
    ]);
    typeSel.value = state.filterType;
    typeSel.addEventListener('change', () => { state.filterType = typeSel.value; render(); });

    const catSel = el('select', { class: 'fn-select' }, [
        el('option', { value: 'all', text: 'Todas categorias' }),
        ...state.data.categories.map(c => el('option', { value: c.id, text: c.name }))
    ]);
    catSel.value = state.filterCategory;
    catSel.addEventListener('change', () => { state.filterCategory = catSel.value; render(); });

    const accSel = el('select', { class: 'fn-select' }, [
        el('option', { value: 'all', text: 'Todas contas' }),
        ...state.data.accounts.map(a => el('option', { value: a.id, text: a.name }))
    ]);
    accSel.value = state.filterAccount;
    accSel.addEventListener('change', () => { state.filterAccount = accSel.value; render(); });

    const searchInput = el('input', { type: 'search', class: 'fn-input', value: state.search, placeholder: 'Buscar descrição...' });
    searchInput.addEventListener('input', () => { state.search = searchInput.value; renderTxTableOnly(); });

    const txTableSlot = el('div', { class: 'fn-tx-list' });
    function renderTxTableOnly() {
        const list = filteredTransactions();
        const head = el('div', { class: 'fn-tx-row fn-tx-head' }, [
            el('span', { text: 'Data' }),
            el('span', { text: 'Descrição' }),
            el('span', { text: 'Categoria' }),
            el('span', { text: 'Conta' }),
            el('span', { text: 'Valor' }),
            el('span', { text: 'Ações' })
        ]);
        const rows = list.map(tx => {
            const cat = catById(tx.categoryId);
            const acc = accById(tx.accountId);
            const edit = el('button', { type: 'button', class: 'fn-btn fn-btn-sm', text: 'Editar' });
            edit.addEventListener('click', () => openTxModal(tx));
            const del = el('button', { type: 'button', class: 'fn-btn fn-btn-danger fn-btn-sm', text: '×' });
            del.addEventListener('click', async () => {
                state.data.transactions = state.data.transactions.filter(x => x.id !== tx.id);
                await persist();
                render();
            });
            return el('div', { class: 'fn-tx-row' }, [
                el('span', { text: tx.date }),
                el('strong', { text: tx.description }),
                el('span', { text: cat.name }),
                el('span', { text: acc.name }),
                el('span', {
                    class: `fn-tx-amt ${tx.type === 'income' ? 'fn-pos' : 'fn-neg'}`,
                    text: `${tx.type === 'income' ? '+' : '-'}${brl.format(tx.amount)}`
                }),
                el('div', { class: 'fn-actions' }, [edit, del])
            ]);
        });
        txTableSlot.replaceChildren(
            head,
            ...(rows.length ? rows : [el('div', { class: 'fn-empty', text: 'Nenhuma movimentação encontrada.' })])
        );
    }
    renderTxTableOnly();

    const listCard = el('section', { class: 'fn-card' }, [
        el('h3', { text: `Movimentações (${txs.length})` }),
        el('div', { class: 'fn-filters' }, [periodSel, monthInput, typeSel, catSel, accSel, searchInput]),
        txTableSlot
    ]);
    listCard.querySelector('.fn-filters').style.marginBottom = '10px';

    return [kpis, charts, listCard];
}

function renderBudgets() {
    const monthInput = el('input', { type: 'month', class: 'fn-input', value: state.month });
    monthInput.addEventListener('change', () => { if (monthInput.value) { state.month = monthInput.value; render(); } });

    const expCats = state.data.categories.filter(c => c.type === 'expense');
    const rows = expCats.map(cat => {
        const key = `${state.month}:${cat.id}`;
        const limit = Number(state.data.budgets[key]) || 0;
        const spent = state.data.transactions
            .filter(t => t.type === 'expense' && t.categoryId === cat.id && t.date.startsWith(state.month))
            .reduce((s, t) => s + t.amount, 0);
        const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
        const over = limit > 0 && spent > limit;
        const warn = limit > 0 && pct >= 80 && !over;

        const limitInput = el('input', { type: 'number', class: 'fn-input', min: '0', step: '50', value: limit ? String(limit) : '', placeholder: 'Definir meta R$' });
        limitInput.style.width = '140px';
        const saveBtn = el('button', { type: 'button', class: 'fn-btn fn-btn-sm', text: 'Definir' });
        async function saveLimit() {
            const val = Number(limitInput.value);
            if (!Number.isFinite(val) || val <= 0) delete state.data.budgets[key];
            else state.data.budgets[key] = Math.round(val * 100) / 100;
            await persist();
            render();
        }
        saveBtn.addEventListener('click', saveLimit);
        limitInput.addEventListener('keydown', e => { if (e.key === 'Enter') saveLimit(); });

        const fill = el('div', { class: `fn-bar-fill ${over ? 'over' : (warn ? 'warn' : '')}`.trim() });
        fill.style.width = `${pct}%`;

        return el('div', { class: 'fn-budget-row' }, [
            el('div', { class: 'fn-budget-top' }, [
                el('span', { text: cat.name }),
                el('span', {
                    class: over ? 'fn-neg' : '',
                    text: limit ? `${brl.format(spent)} de ${brl.format(limit)} (${Math.round((spent / limit) * 100)}%)` : `${brl.format(spent)} gastos (sem teto)`
                })
            ]),
            el('div', { class: 'fn-bar-track' }, [fill]),
            el('div', { class: 'fn-actions' }, [limitInput, saveBtn])
        ]);
    });

    const top = el('div', { class: 'fn-topbar' }, [
        el('h3', { text: 'Orçamentos mensais por categoria' }),
        monthInput
    ]);
    return [el('section', { class: 'fn-card' }, [top, ...rows])];
}

function renderManage() {
    // Accounts & Cards
    const accName = el('input', { type: 'text', class: 'fn-input', placeholder: 'Nome da conta ou cartão...' });
    const accKind = el('select', { class: 'fn-select' }, [
        el('option', { value: 'Conta', text: 'Conta' }),
        el('option', { value: 'Cartão', text: 'Cartão' }),
        el('option', { value: 'Dinheiro', text: 'Dinheiro' }),
        el('option', { value: 'Poupança', text: 'Poupança' })
    ]);
    const accInit = el('input', { type: 'number', class: 'fn-input', step: '0.01', value: '0', placeholder: 'Saldo inicial' });
    accInit.style.width = '120px';
    const accAdd = el('button', { type: 'button', class: 'fn-btn fn-btn-primary', text: 'Adicionar' });
    accAdd.addEventListener('click', async () => {
        const name = accName.value.trim();
        if (!name) return;
        state.data.accounts.push({ id: uid(), name, kind: accKind.value, initial: Number(accInit.value) || 0 });
        await persist();
        render();
    });

    const accList = state.data.accounts.map(a => {
        const bal = accountBalance(a);
        const del = el('button', { type: 'button', class: 'fn-btn fn-btn-danger fn-btn-sm', text: 'Remover' });
        del.disabled = state.data.accounts.length <= 1;
        del.addEventListener('click', async () => {
            state.data.accounts = state.data.accounts.filter(x => x.id !== a.id);
            await persist();
            render();
        });
        return el('div', { class: 'fn-legend-row' }, [
            el('span', { text: `${a.name} (${a.kind})` }),
            el('div', { class: 'fn-actions' }, [
                el('strong', { class: bal >= 0 ? 'fn-pos' : 'fn-neg', text: brl.format(bal) }),
                del
            ])
        ]);
    });

    // Categories
    const catName = el('input', { type: 'text', class: 'fn-input', placeholder: 'Nova categoria...' });
    const catType = el('select', { class: 'fn-select' }, [
        el('option', { value: 'expense', text: 'Despesa' }),
        el('option', { value: 'income', text: 'Receita' })
    ]);
    const catColor = el('input', { type: 'color', class: 'fn-input', value: '#0288d1' });
    catColor.style.padding = '2px';
    catColor.style.width = '44px';
    const catAdd = el('button', { type: 'button', class: 'fn-btn fn-btn-primary', text: 'Adicionar' });
    catAdd.addEventListener('click', async () => {
        const name = catName.value.trim();
        if (!name) return;
        state.data.categories.push({ id: uid(), name, type: catType.value, color: catColor.value });
        await persist();
        render();
    });

    const catList = state.data.categories.map(c => {
        const dot = el('span', { class: 'fn-dot' });
        dot.style.backgroundColor = c.color;
        const del = el('button', { type: 'button', class: 'fn-btn fn-btn-danger fn-btn-sm', text: 'Remover' });
        del.disabled = state.data.categories.length <= 2;
        del.addEventListener('click', async () => {
            state.data.categories = state.data.categories.filter(x => x.id !== c.id);
            await persist();
            render();
        });
        return el('div', { class: 'fn-legend-row' }, [
            el('span', {}, [dot, document.createTextNode(`${c.name} (${c.type === 'income' ? 'Receita' : 'Despesa'})`)]),
            del
        ]);
    });

    return [el('div', { class: 'fn-grid-2' }, [
        el('section', { class: 'fn-card' }, [
            el('h3', { text: 'Contas e cartões' }),
            el('div', { class: 'fn-filters' }, [accName, accKind, accInit, accAdd]),
            el('div', { class: 'fn-legend' }, accList)
        ]),
        el('section', { class: 'fn-card' }, [
            el('h3', { text: 'Categorias personalizadas' }),
            el('div', { class: 'fn-filters' }, [catName, catType, catColor, catAdd]),
            el('div', { class: 'fn-legend' }, catList)
        ])
    ])];
}

function render() {
    const txs = filteredTransactions();

    const tabs = [
        ['overview', 'Visão Geral & Relatórios'],
        ['budgets', 'Orçamentos'],
        ['manage', 'Contas & Categorias']
    ].map(([id, label]) => {
        const b = el('button', { type: 'button', class: `fn-tab ${state.tab === id ? 'active' : ''}`.trim(), text: label });
        b.addEventListener('click', () => { state.tab = id; render(); });
        return b;
    });

    const addBtn = el('button', { type: 'button', class: 'fn-btn fn-btn-primary', text: '+ Movimentação' });
    addBtn.addEventListener('click', () => openTxModal(null));

    const csvBtn = el('button', { type: 'button', class: 'fn-btn', text: 'Exportar CSV' });
    csvBtn.addEventListener('click', () => openExportModal(txs));

    const topbar = el('header', { class: 'fn-topbar' }, [
        el('div', { class: 'fn-tabs' }, tabs),
        el('div', { class: 'fn-actions' }, [csvBtn, addBtn])
    ]);

    let body = [];
    if (state.tab === 'overview') body = renderOverview(txs);
    else if (state.tab === 'budgets') body = renderBudgets();
    else body = renderManage();

    app.replaceChildren(topbar, ...body);
}

async function onInit() {
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && Array.isArray(saved.transactions)) {
            state.data = {
                categories: Array.isArray(saved.categories) ? saved.categories : defaultData().categories,
                accounts: Array.isArray(saved.accounts) ? saved.accounts : defaultData().accounts,
                budgets: saved.budgets && typeof saved.budgets === 'object' ? saved.budgets : {},
                transactions: saved.transactions
            };
        } else {
            await persist();
        }
    } catch (_) {
        state.data = defaultData();
    }
    render();
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
