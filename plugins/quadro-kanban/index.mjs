const STORAGE_KEY = 'kanban_v1';

const PRIORITIES = {
    high: { label: 'Alta', cls: 'kb-prio-high' },
    medium: { label: 'Média', cls: 'kb-prio-medium' },
    low: { label: 'Baixa', cls: 'kb-prio-low' }
};

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function plusDaysISO(delta) {
    const d = new Date();
    d.setDate(d.getDate() + delta);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function defaultBoards() {
    const colTodo = uid();
    const colDoing = uid();
    const colDone = uid();
    return [{
        id: uid(),
        name: 'Organização Pessoal',
        columns: [
            {
                id: colTodo,
                name: 'A fazer',
                cards: [
                    {
                        id: uid(),
                        title: 'Planejar metas do mês',
                        description: 'Listar prioridades pessoais e prazos da semana.',
                        priority: 'high',
                        tags: ['planejamento', 'foco'],
                        dueDate: plusDaysISO(2)
                    },
                    {
                        id: uid(),
                        title: 'Organizar leituras pendentes',
                        description: 'Separar artigos técnicos para leitura.',
                        priority: 'low',
                        tags: ['estudos'],
                        dueDate: plusDaysISO(6)
                    }
                ]
            },
            {
                id: colDoing,
                name: 'Em andamento',
                cards: [
                    {
                        id: uid(),
                        title: 'Revisar fluxo de tarefas',
                        description: 'Arraste cartões entre colunas ou use as setas para reorganizar.',
                        priority: 'medium',
                        tags: ['kanban', 'rotina'],
                        dueDate: todayISO()
                    }
                ]
            },
            {
                id: colDone,
                name: 'Concluído',
                cards: [
                    {
                        id: uid(),
                        title: 'Configurar quadro inicial',
                        description: 'Estrutura padrão pronta para uso imediato.',
                        priority: 'low',
                        tags: ['setup'],
                        dueDate: ''
                    }
                ]
            }
        ]
    }];
}

const state = {
    boards: defaultBoards(),
    activeBoardId: null,
    search: '',
    filterPriority: 'all',
    filterTag: 'all',
    filterDue: 'all', // 'all' | 'overdue' | 'today' | 'week' | 'none'
    dragPayload: null // { colId, cardId }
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

function getRoot() {
    let root = document.querySelector('[id^="app-"]') || document.getElementById('app') || document.getElementById('pg-plugin-root');
    if (!root) {
        root = document.createElement('div');
        root.id = 'pg-plugin-root';
        document.body.append(root);
    }
    return root;
}

async function persist() {
    await window.pluggeding.storage.set(STORAGE_KEY, { boards: state.boards, activeBoardId: state.activeBoardId });
}

function activeBoard() {
    let b = state.boards.find(x => x.id === state.activeBoardId);
    if (!b && state.boards.length) {
        b = state.boards[0];
        state.activeBoardId = b.id;
    }
    return b || null;
}

function cardMatchesFilters(card) {
    const q = state.search.trim().toLowerCase();
    if (q) {
        const hay = `${card.title} ${card.description || ''} ${(card.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
    }
    if (state.filterPriority !== 'all' && card.priority !== state.filterPriority) return false;
    if (state.filterTag !== 'all' && !(card.tags || []).includes(state.filterTag)) return false;

    const today = todayISO();
    const weekEnd = plusDaysISO(7);
    if (state.filterDue === 'overdue' && (!card.dueDate || card.dueDate >= today)) return false;
    if (state.filterDue === 'today' && card.dueDate !== today) return false;
    if (state.filterDue === 'week' && (!card.dueDate || card.dueDate < today || card.dueDate > weekEnd)) return false;
    if (state.filterDue === 'none' && Boolean(card.dueDate)) return false;
    return true;
}

function openBoardModal(existing = null) {
    const isEdit = Boolean(existing);
    const nameIn = el('input', { type: 'text', class: 'kb-input', value: existing?.name || '', placeholder: 'Nome do quadro' });
    const close = () => back.remove();

    const saveBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-primary', text: isEdit ? 'Salvar' : 'Criar quadro' });
    saveBtn.addEventListener('click', async () => {
        const name = nameIn.value.trim();
        if (!name) return nameIn.focus();
        if (isEdit) {
            existing.name = name;
        } else {
            const nb = {
                id: uid(),
                name,
                columns: [
                    { id: uid(), name: 'A fazer', cards: [] },
                    { id: uid(), name: 'Em andamento', cards: [] },
                    { id: uid(), name: 'Concluído', cards: [] }
                ]
            };
            state.boards.push(nb);
            state.activeBoardId = nb.id;
        }
        await persist();
        close();
        render();
    });

    const cancelBtn = el('button', { type: 'button', class: 'kb-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', close);

    const modal = el('div', { class: 'kb-modal' }, [
        el('div', { class: 'kb-modal-head' }, [
            el('h3', { text: isEdit ? 'Renomear quadro' : 'Novo quadro Kanban' }),
            cancelBtn
        ]),
        el('div', { class: 'kb-field' }, [el('label', { text: 'Nome do quadro' }), nameIn]),
        el('div', { class: 'kb-modal-foot' }, [
            el('div', { class: 'kb-modal-foot-right' }, [saveBtn])
        ])
    ]);
    const back = el('div', { class: 'kb-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    nameIn.focus();
}

function openColumnModal(board, existing = null) {
    const isEdit = Boolean(existing);
    const nameIn = el('input', { type: 'text', class: 'kb-input', value: existing?.name || '', placeholder: 'Nome da coluna' });
    const close = () => back.remove();

    const saveBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-primary', text: isEdit ? 'Salvar' : 'Adicionar coluna' });
    saveBtn.addEventListener('click', async () => {
        const name = nameIn.value.trim();
        if (!name) return nameIn.focus();
        if (isEdit) existing.name = name;
        else board.columns.push({ id: uid(), name, cards: [] });
        await persist();
        close();
        render();
    });

    const cancelBtn = el('button', { type: 'button', class: 'kb-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', close);

    const modal = el('div', { class: 'kb-modal' }, [
        el('div', { class: 'kb-modal-head' }, [
            el('h3', { text: isEdit ? 'Renomear coluna' : 'Nova coluna' }),
            cancelBtn
        ]),
        el('div', { class: 'kb-field' }, [el('label', { text: 'Título da coluna' }), nameIn]),
        el('div', { class: 'kb-modal-foot' }, [
            el('div', { class: 'kb-modal-foot-right' }, [saveBtn])
        ])
    ]);
    const back = el('div', { class: 'kb-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    nameIn.focus();
}

function openCardModal(board, col, existing = null) {
    const isEdit = Boolean(existing);
    const titleIn = el('input', { type: 'text', class: 'kb-input', value: existing?.title || '', placeholder: 'Título do cartão' });
    const descIn = el('textarea', { class: 'kb-textarea', rows: '3', placeholder: 'Descrição detalhada...' });
    descIn.value = existing?.description || '';

    const prioSel = el('select', { class: 'kb-select' }, Object.entries(PRIORITIES).map(([k, info]) => {
        const opt = el('option', { value: k, text: info.label });
        if (k === (existing?.priority || 'medium')) opt.selected = true;
        return opt;
    }));

    const dueIn = el('input', { type: 'date', class: 'kb-input', value: existing?.dueDate || '' });
    const tagsIn = el('input', { type: 'text', class: 'kb-input', value: (existing?.tags || []).join(', '), placeholder: 'Ex: urgente, pessoal, design' });

    const colSel = el('select', { class: 'kb-select' }, board.columns.map(c => {
        const opt = el('option', { value: c.id, text: c.name });
        if (c.id === col.id) opt.selected = true;
        return opt;
    }));

    const close = () => back.remove();

    const saveBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-primary', text: isEdit ? 'Salvar alterações' : 'Criar cartão' });
    saveBtn.addEventListener('click', async () => {
        const title = titleIn.value.trim();
        if (!title) return titleIn.focus();

        const tags = Array.from(new Set(
            tagsIn.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
        ));
        const targetCol = board.columns.find(c => c.id === colSel.value) || col;

        const payload = {
            id: existing?.id || uid(),
            title,
            description: descIn.value.trim(),
            priority: prioSel.value,
            dueDate: dueIn.value || '',
            tags
        };

        if (isEdit) {
            if (targetCol.id === col.id) {
                const idx = col.cards.findIndex(x => x.id === existing.id);
                if (idx >= 0) col.cards[idx] = payload;
            } else {
                col.cards = col.cards.filter(x => x.id !== existing.id);
                targetCol.cards.push(payload);
            }
        } else {
            targetCol.cards.push(payload);
        }
        await persist();
        close();
        render();
    });

    const leftBtns = [];
    if (isEdit) {
        const delBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-danger', text: 'Excluir' });
        delBtn.addEventListener('click', async () => {
            col.cards = col.cards.filter(x => x.id !== existing.id);
            await persist();
            close();
            render();
        });
        leftBtns.push(delBtn);
    }

    const cancelBtn = el('button', { type: 'button', class: 'kb-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', close);

    const modal = el('div', { class: 'kb-modal' }, [
        el('div', { class: 'kb-modal-head' }, [
            el('h3', { text: isEdit ? 'Editar cartão' : 'Novo cartão' }),
            cancelBtn
        ]),
        el('div', { class: 'kb-field' }, [el('label', { text: 'Título' }), titleIn]),
        el('div', { class: 'kb-field' }, [el('label', { text: 'Descrição' }), descIn]),
        el('div', { class: 'kb-row-2' }, [
            el('div', { class: 'kb-field' }, [el('label', { text: 'Prioridade' }), prioSel]),
            el('div', { class: 'kb-field' }, [el('label', { text: 'Vencimento' }), dueIn])
        ]),
        el('div', { class: 'kb-row-2' }, [
            el('div', { class: 'kb-field' }, [el('label', { text: 'Etiquetas (vírgula)' }), tagsIn]),
            el('div', { class: 'kb-field' }, [el('label', { text: 'Coluna' }), colSel])
        ]),
        el('div', { class: 'kb-modal-foot' }, [
            ...leftBtns,
            el('div', { class: 'kb-modal-foot-right' }, [cancelBtn.cloneNode(true), saveBtn])
        ])
    ]);
    modal.querySelector('.kb-modal-foot-right .kb-btn:not(.kb-btn-primary)')?.addEventListener('click', close);

    const back = el('div', { class: 'kb-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    titleIn.focus();
}

function moveCardTo(board, fromColId, cardId, toColId, targetCardId = null) {
    const fromCol = board.columns.find(c => c.id === fromColId);
    const toCol = board.columns.find(c => c.id === toColId);
    if (!fromCol || !toCol) return;
    const fromIdx = fromCol.cards.findIndex(c => c.id === cardId);
    if (fromIdx < 0) return;
    const [card] = fromCol.cards.splice(fromIdx, 1);

    if (targetCardId) {
        const toIdx = toCol.cards.findIndex(c => c.id === targetCardId);
        if (toIdx >= 0) {
            toCol.cards.splice(toIdx, 0, card);
            return;
        }
    }
    toCol.cards.push(card);
}

function renderCardNode(board, col, card, visibleIndex, visibleList) {
    const today = todayISO();
    const prio = PRIORITIES[card.priority] || PRIORITIES.medium;

    const badges = [el('span', { class: `kb-prio ${prio.cls}`, text: prio.label })];
    if (card.dueDate) {
        const dueCls = card.dueDate < today ? 'kb-due overdue' : card.dueDate === today ? 'kb-due today' : 'kb-due';
        const [, m, d] = card.dueDate.split('-');
        badges.push(el('span', { class: dueCls, text: `${d}/${m}` }));
    }
    for (const tag of (card.tags || [])) {
        badges.push(el('span', { class: 'kb-tag', text: `#${tag}` }));
    }

    const upBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-sm', text: '↑', title: 'Mover acima' });
    upBtn.disabled = visibleIndex === 0;
    upBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const prev = visibleList[visibleIndex - 1];
        if (!prev) return;
        const a = col.cards.findIndex(x => x.id === card.id);
        const b = col.cards.findIndex(x => x.id === prev.id);
        if (a >= 0 && b >= 0) {
            [col.cards[a], col.cards[b]] = [col.cards[b], col.cards[a]];
            await persist();
            render();
        }
    });

    const downBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-sm', text: '↓', title: 'Mover abaixo' });
    downBtn.disabled = visibleIndex === visibleList.length - 1;
    downBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const next = visibleList[visibleIndex + 1];
        if (!next) return;
        const a = col.cards.findIndex(x => x.id === card.id);
        const b = col.cards.findIndex(x => x.id === next.id);
        if (a >= 0 && b >= 0) {
            [col.cards[a], col.cards[b]] = [col.cards[b], col.cards[a]];
            await persist();
            render();
        }
    });

    const node = el('article', { class: 'kb-card', draggable: 'true' }, [
        el('div', { class: 'kb-card-top' }, [
            el('div', { class: 'kb-card-title', text: card.title })
        ]),
        ...(card.description ? [el('div', { class: 'kb-card-desc', text: card.description })] : []),
        el('div', { class: 'kb-badges' }, badges),
        el('div', { class: 'kb-card-foot' }, [
            el('div', { class: 'kb-row' }, [upBtn, downBtn]),
            el('span', { class: 'kb-due', text: 'Editar' })
        ])
    ]);

    node.addEventListener('click', () => openCardModal(board, col, card));
    node.addEventListener('dragstart', (e) => {
        state.dragPayload = { colId: col.id, cardId: card.id };
        node.classList.add('dragging');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    node.addEventListener('dragend', () => {
        state.dragPayload = null;
        node.classList.remove('dragging');
    });
    node.addEventListener('dragover', (e) => e.preventDefault());
    node.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!state.dragPayload || state.dragPayload.cardId === card.id) return;
        moveCardTo(board, state.dragPayload.colId, state.dragPayload.cardId, col.id, card.id);
        state.dragPayload = null;
        await persist();
        render();
    });

    return node;
}

function render() {
    const root = getRoot();
    const board = activeBoard();

    const boardSel = el('select', { class: 'kb-select' }, state.boards.map(b => {
        const opt = el('option', { value: b.id, text: b.name });
        if (board && b.id === board.id) opt.selected = true;
        return opt;
    }));
    boardSel.addEventListener('change', async () => {
        state.activeBoardId = boardSel.value;
        state.filterTag = 'all';
        await persist();
        render();
    });

    const newBoardBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-primary', text: '+ Novo quadro' });
    newBoardBtn.addEventListener('click', () => openBoardModal(null));

    const renameBoardBtn = el('button', { type: 'button', class: 'kb-btn', text: 'Renomear' });
    renameBoardBtn.disabled = !board;
    renameBoardBtn.addEventListener('click', () => board && openBoardModal(board));

    const delBoardBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-danger', text: 'Excluir quadro' });
    delBoardBtn.disabled = state.boards.length <= 1;
    delBoardBtn.addEventListener('click', async () => {
        if (!board || state.boards.length <= 1) return;
        state.boards = state.boards.filter(b => b.id !== board.id);
        state.activeBoardId = state.boards[0]?.id || null;
        await persist();
        render();
    });

    const newCardBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-primary', text: '+ Novo cartão' });
    newCardBtn.disabled = !board || !board.columns.length;
    newCardBtn.addEventListener('click', () => {
        if (board && board.columns.length) openCardModal(board, board.columns[0], null);
    });

    const topbar = el('header', { class: 'kb-topbar' }, [
        el('div', { class: 'kb-row' }, [boardSel, newBoardBtn, renameBoardBtn, delBoardBtn]),
        el('div', { class: 'kb-row' }, [newCardBtn])
    ]);

    const allTags = new Set();
    if (board) {
        for (const c of board.columns) {
            for (const card of c.cards) {
                for (const t of (card.tags || [])) allTags.add(t);
            }
        }
    }

    const searchIn = el('input', {
        type: 'search',
        class: 'kb-input kb-search',
        value: state.search,
        placeholder: 'Pesquisar cartões por título, descrição ou etiqueta...'
    });
    searchIn.addEventListener('input', () => {
        const pos = searchIn.selectionStart;
        state.search = searchIn.value;
        render();
        const next = document.querySelector('.kb-search');
        if (next) {
            next.focus();
            if (typeof pos === 'number') next.setSelectionRange(pos, pos);
        }
    });

    const prioFilter = el('select', { class: 'kb-select' }, [
        el('option', { value: 'all', text: 'Todas prioridades' }),
        ...Object.entries(PRIORITIES).map(([k, info]) => {
            const opt = el('option', { value: k, text: `Prioridade: ${info.label}` });
            if (state.filterPriority === k) opt.selected = true;
            return opt;
        })
    ]);
    prioFilter.addEventListener('change', () => { state.filterPriority = prioFilter.value; render(); });

    const tagFilter = el('select', { class: 'kb-select' }, [
        el('option', { value: 'all', text: 'Todas etiquetas' }),
        ...Array.from(allTags).sort().map(t => {
            const opt = el('option', { value: t, text: `#${t}` });
            if (state.filterTag === t) opt.selected = true;
            return opt;
        })
    ]);
    tagFilter.addEventListener('change', () => { state.filterTag = tagFilter.value; render(); });

    const dueFilter = el('select', { class: 'kb-select' }, [
        ['all', 'Todos os prazos'],
        ['overdue', 'Atrasados'],
        ['today', 'Vence hoje'],
        ['week', 'Próximos 7 dias'],
        ['none', 'Sem prazo']
    ].map(([k, lbl]) => {
        const opt = el('option', { value: k, text: lbl });
        if (state.filterDue === k) opt.selected = true;
        return opt;
    }));
    dueFilter.addEventListener('change', () => { state.filterDue = dueFilter.value; render(); });

    const filters = el('div', { class: 'kb-filters' }, [searchIn, prioFilter, tagFilter, dueFilter]);

    const boardWrap = el('main', { class: 'kb-board' });
    if (board) {
        board.columns.forEach((col, colIdx) => {
            const visibleCards = col.cards.filter(cardMatchesFilters);
            const leftBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-sm', text: '◀', title: 'Mover coluna para esquerda' });
            leftBtn.disabled = colIdx === 0;
            leftBtn.addEventListener('click', async () => {
                [board.columns[colIdx - 1], board.columns[colIdx]] = [board.columns[colIdx], board.columns[colIdx - 1]];
                await persist();
                render();
            });

            const rightBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-sm', text: '▶', title: 'Mover coluna para direita' });
            rightBtn.disabled = colIdx === board.columns.length - 1;
            rightBtn.addEventListener('click', async () => {
                [board.columns[colIdx + 1], board.columns[colIdx]] = [board.columns[colIdx], board.columns[colIdx + 1]];
                await persist();
                render();
            });

            const editColBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-sm', text: '✎', title: 'Renomear coluna' });
            editColBtn.addEventListener('click', () => openColumnModal(board, col));

            const delColBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-sm kb-btn-danger', text: '✕', title: 'Remover coluna' });
            delColBtn.disabled = board.columns.length <= 1;
            delColBtn.addEventListener('click', async () => {
                if (board.columns.length <= 1) return;
                board.columns = board.columns.filter(c => c.id !== col.id);
                await persist();
                render();
            });

            const cardsBox = el('div', { class: 'kb-cards' });
            if (!visibleCards.length) {
                cardsBox.append(el('div', { class: 'kb-empty-col', text: col.cards.length ? 'Nenhum cartão com este filtro.' : 'Sem cartões nesta coluna.' }));
            } else {
                visibleCards.forEach((card, idx) => cardsBox.append(renderCardNode(board, col, card, idx, visibleCards)));
            }

            const addCardBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-sm', text: '+ Adicionar cartão' });
            addCardBtn.addEventListener('click', () => openCardModal(board, col, null));

            const colNode = el('section', { class: 'kb-col' }, [
                el('div', { class: 'kb-col-head' }, [
                    el('div', { class: 'kb-col-title-wrap' }, [
                        el('h3', { class: 'kb-col-title', text: col.name }),
                        el('span', { class: 'kb-count', text: String(visibleCards.length) })
                    ]),
                    el('div', { class: 'kb-row' }, [leftBtn, rightBtn, editColBtn, delColBtn])
                ]),
                cardsBox,
                addCardBtn
            ]);

            colNode.addEventListener('dragover', (e) => {
                e.preventDefault();
                colNode.classList.add('drop-target');
            });
            colNode.addEventListener('dragleave', () => colNode.classList.remove('drop-target'));
            colNode.addEventListener('drop', async (e) => {
                e.preventDefault();
                colNode.classList.remove('drop-target');
                if (!state.dragPayload) return;
                moveCardTo(board, state.dragPayload.colId, state.dragPayload.cardId, col.id, null);
                state.dragPayload = null;
                await persist();
                render();
            });

            boardWrap.append(colNode);
        });

        const quickColIn = el('input', { type: 'text', class: 'kb-input', placeholder: 'Nome da nova coluna...' });
        const quickColBtn = el('button', { type: 'button', class: 'kb-btn kb-btn-primary', text: '+ Criar coluna' });
        quickColBtn.addEventListener('click', async () => {
            const name = quickColIn.value.trim();
            if (!name) return quickColIn.focus();
            board.columns.push({ id: uid(), name, cards: [] });
            await persist();
            render();
        });
        boardWrap.append(el('div', { class: 'kb-add-col-card' }, [quickColIn, quickColBtn]));
    }

    root.replaceChildren(el('div', { class: 'kb-app' }, [topbar, filters, boardWrap]));
}

let initialized = false;
async function onInit() {
    if (initialized) return;
    initialized = true;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && Array.isArray(saved.boards) && saved.boards.length) {
            state.boards = saved.boards;
            state.activeBoardId = saved.activeBoardId || saved.boards[0].id;
        } else {
            state.activeBoardId = state.boards[0].id;
            await persist();
        }
    } catch {
        state.activeBoardId = state.boards[0].id;
    }
    render();
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
