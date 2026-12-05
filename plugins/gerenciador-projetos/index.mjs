const STORAGE_KEY = 'projects_v1';

const STATUSES = [
    { id: 'todo', label: 'A fazer' },
    { id: 'doing', label: 'Em progresso' },
    { id: 'done', label: 'Concluído' }
];

const PRIORITIES = {
    high: { label: 'Alta', cls: 'gp-prio-high' },
    medium: { label: 'Média', cls: 'gp-prio-medium' },
    low: { label: 'Baixa', cls: 'gp-prio-low' }
};

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function defaultProjects() {
    const today = new Date();
    const plusDays = n => {
        const d = new Date(today);
        d.setDate(d.getDate() + n);
        return d.toISOString().slice(0, 10);
    };
    return [{
        id: uid(),
        name: 'Lançamento Portal Web',
        description: 'Planejamento inicial, revisão de interface e publicação.',
        deadline: plusDays(14),
        tasks: [
            {
                id: uid(),
                title: 'Definir arquitetura e layout principal',
                status: 'done',
                priority: 'high',
                dueDate: plusDays(-1),
                tags: ['design', 'ui'],
                subtasks: [
                    { id: uid(), text: 'Aprovar paleta e tipografia', done: true },
                    { id: uid(), text: 'Validar responsividade mobile', done: true }
                ]
            },
            {
                id: uid(),
                title: 'Implementar módulos centrais',
                status: 'doing',
                priority: 'high',
                dueDate: plusDays(4),
                tags: ['dev', 'core'],
                subtasks: [
                    { id: uid(), text: 'Integração com SDK', done: true },
                    { id: uid(), text: 'Testes de persistência', done: false }
                ]
            },
            {
                id: uid(),
                title: 'Revisar documentação final',
                status: 'todo',
                priority: 'medium',
                dueDate: plusDays(9),
                tags: ['docs'],
                subtasks: []
            }
        ],
        activity: [
            { at: Date.now() - 3600000, text: 'Projeto criado com tarefas iniciais.' }
        ]
    }];
}

const state = {
    projects: [],
    activeId: null,
    view: 'kanban',
    search: '',
    filterStatus: 'all',
    filterPriority: 'all',
    filterTag: 'all',
    showActivity: false,
    dragTaskId: null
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

function activeProject() {
    return state.projects.find(p => p.id === state.activeId) || state.projects[0] || null;
}

function logActivity(project, message) {
    if (!project) return;
    if (!Array.isArray(project.activity)) project.activity = [];
    project.activity.unshift({ at: Date.now(), text: message });
    if (project.activity.length > 50) project.activity.length = 50;
}

async function persist() {
    await window.pluggeding.storage.set(STORAGE_KEY, {
        activeId: state.activeId,
        projects: state.projects
    });
}

function isOverdue(task) {
    if (!task.dueDate || task.status === 'done') return false;
    return task.dueDate < new Date().toISOString().slice(0, 10);
}

function projectStats(project) {
    const tasks = project?.tasks || [];
    const total = tasks.length;
    const done = tasks.filter(t => t.status === 'done').length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    return { total, done, pct };
}

function filteredTasks(project) {
    const q = state.search.trim().toLowerCase();
    return (project?.tasks || []).filter(t => {
        if (state.filterStatus !== 'all' && t.status !== state.filterStatus) return false;
        if (state.filterPriority !== 'all' && t.priority !== state.filterPriority) return false;
        if (state.filterTag !== 'all' && !(t.tags || []).includes(state.filterTag)) return false;
        if (q) {
            const hay = `${t.title} ${(t.tags || []).join(' ')}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
}

// Root DOM
const shell = el('div', { class: 'gp-shell' });
const sidebar = el('aside', { class: 'gp-sidebar' });
const main = el('main', { class: 'gp-main' });
const modalBackdrop = el('div', { class: 'gp-modal-backdrop hidden' });
const modalBox = el('div', { class: 'gp-modal' });
modalBackdrop.append(modalBox);
shell.append(sidebar, main);
document.body.append(shell, modalBackdrop);

function closeModal() {
    modalBackdrop.classList.add('hidden');
    modalBox.replaceChildren();
}
modalBackdrop.addEventListener('click', e => {
    if (e.target === modalBackdrop) closeModal();
});

function openProjectModal(existing = null) {
    const title = el('h3', { text: existing ? 'Editar projeto' : 'Novo projeto' });
    title.style.margin = '0';
    const nameInput = el('input', { type: 'text', class: 'gp-input', value: existing?.name || '', placeholder: 'Ex: Redesign do site' });
    const descInput = el('textarea', { class: 'gp-textarea', rows: '2', placeholder: 'Objetivo do projeto...' });
    descInput.value = existing?.description || '';
    const deadlineInput = el('input', { type: 'date', class: 'gp-input', value: existing?.deadline || '' });

    const saveBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-primary', text: existing ? 'Salvar' : 'Criar projeto' });
    const cancelBtn = el('button', { type: 'button', class: 'gp-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', closeModal);

    async function submit() {
        const name = nameInput.value.trim();
        if (!name) { nameInput.focus(); return; }
        if (existing) {
            existing.name = name;
            existing.description = descInput.value.trim();
            existing.deadline = deadlineInput.value;
            logActivity(existing, `Projeto atualizado (${name}).`);
        } else {
            const p = {
                id: uid(),
                name,
                description: descInput.value.trim(),
                deadline: deadlineInput.value,
                tasks: [],
                activity: [{ at: Date.now(), text: `Projeto "${name}" criado.` }]
            };
            state.projects.unshift(p);
            state.activeId = p.id;
        }
        await persist();
        closeModal();
        render();
    }

    saveBtn.addEventListener('click', submit);
    nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });

    const footerRow = el('div', { class: 'gp-toolbar' }, [cancelBtn, saveBtn]);
    footerRow.style.justifyContent = 'flex-end';

    modalBox.replaceChildren(
        title,
        el('div', { class: 'gp-field' }, [el('label', { text: 'Nome do projeto' }), nameInput]),
        el('div', { class: 'gp-field' }, [el('label', { text: 'Descrição' }), descInput]),
        el('div', { class: 'gp-field' }, [el('label', { text: 'Prazo final' }), deadlineInput]),
        footerRow
    );
    modalBackdrop.classList.remove('hidden');
    nameInput.focus();
}

function openTaskModal(project, existing = null, defaultStatus = 'todo') {
    const title = el('h3', { text: existing ? 'Editar tarefa' : 'Nova tarefa' });
    title.style.margin = '0';
    const nameInput = el('input', { type: 'text', class: 'gp-input', value: existing?.title || '', placeholder: 'Título da tarefa...' });

    const prioSelect = el('select', { class: 'gp-select' }, Object.entries(PRIORITIES).map(([k, v]) => {
        const opt = el('option', { value: k, text: v.label });
        if ((existing?.priority || 'medium') === k) opt.selected = true;
        return opt;
    }));

    const statusSelect = el('select', { class: 'gp-select' }, STATUSES.map(s => {
        const opt = el('option', { value: s.id, text: s.label });
        if ((existing?.status || defaultStatus) === s.id) opt.selected = true;
        return opt;
    }));

    const dueInput = el('input', { type: 'date', class: 'gp-input', value: existing?.dueDate || '' });
    const tagsInput = el('input', { type: 'text', class: 'gp-input', value: (existing?.tags || []).join(', '), placeholder: 'Ex: ui, backend, urgente' });

    const saveBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-primary', text: existing ? 'Salvar alterações' : 'Adicionar tarefa' });
    const cancelBtn = el('button', { type: 'button', class: 'gp-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', closeModal);

    async function submit() {
        const text = nameInput.value.trim();
        if (!text) { nameInput.focus(); return; }
        const tags = tagsInput.value.split(',').map(s => s.trim()).filter(Boolean);
        if (existing) {
            const oldStatus = existing.status;
            existing.title = text;
            existing.priority = prioSelect.value;
            existing.status = statusSelect.value;
            existing.dueDate = dueInput.value;
            existing.tags = tags;
            if (oldStatus !== existing.status) {
                const stLabel = STATUSES.find(s => s.id === existing.status)?.label || existing.status;
                logActivity(project, `"${text}" movida para ${stLabel}.`);
            } else {
                logActivity(project, `Tarefa "${text}" atualizada.`);
            }
        } else {
            project.tasks.unshift({
                id: uid(),
                title: text,
                priority: prioSelect.value,
                status: statusSelect.value,
                dueDate: dueInput.value,
                tags,
                subtasks: []
            });
            logActivity(project, `Tarefa "${text}" adicionada.`);
        }
        await persist();
        closeModal();
        render();
    }

    saveBtn.addEventListener('click', submit);
    nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });

    const footerRow = el('div', { class: 'gp-toolbar' }, [cancelBtn, saveBtn]);
    footerRow.style.justifyContent = 'flex-end';

    modalBox.replaceChildren(
        title,
        el('div', { class: 'gp-field' }, [el('label', { text: 'Título' }), nameInput]),
        el('div', { class: 'gp-row-2' }, [
            el('div', { class: 'gp-field' }, [el('label', { text: 'Prioridade' }), prioSelect]),
            el('div', { class: 'gp-field' }, [el('label', { text: 'Status' }), statusSelect])
        ]),
        el('div', { class: 'gp-row-2' }, [
            el('div', { class: 'gp-field' }, [el('label', { text: 'Prazo' }), dueInput]),
            el('div', { class: 'gp-field' }, [el('label', { text: 'Etiquetas (vírgula)' }), tagsInput])
        ]),
        footerRow
    );
    modalBackdrop.classList.remove('hidden');
    nameInput.focus();
}

function renderSidebar() {
    const newBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-primary gp-btn-sm', text: '+ Projeto' });
    newBtn.addEventListener('click', () => openProjectModal(null));

    const items = state.projects.map(p => {
        const { done, total, pct } = projectStats(p);
        const isActive = p.id === activeProject()?.id;
        const textWrap = el('div', {}, [
            el('div', { class: 'gp-project-name', text: p.name }),
            el('div', { class: 'gp-project-meta', text: `${done}/${total} tarefas · ${pct}%` })
        ]);
        textWrap.style.minWidth = '0';
        textWrap.style.flex = '1';
        const row = el('li', { class: `gp-project-item ${isActive ? 'active' : ''}`.trim() }, [textWrap]);
        row.addEventListener('click', async () => {
            state.activeId = p.id;
            state.filterTag = 'all';
            await persist();
            render();
        });
        return row;
    });

    sidebar.replaceChildren(
        el('div', { class: 'gp-brand' }, [el('h1', { text: 'Projetos' }), newBtn]),
        el('ul', { class: 'gp-project-list' }, items.length ? items : [el('li', { class: 'gp-empty', text: 'Nenhum projeto.' })])
    );
}

function buildTaskCard(project, task) {
    const prio = PRIORITIES[task.priority] || PRIORITIES.medium;
    const subTotal = (task.subtasks || []).length;
    const subDone = (task.subtasks || []).filter(s => s.done).length;
    const overdue = isOverdue(task);

    const meta = el('div', { class: 'gp-task-meta' }, [
        el('span', { class: prio.cls, text: prio.label }),
        ...(task.dueDate ? [el('span', { class: overdue ? 'gp-overdue' : '', text: overdue ? `Atrasada (${task.dueDate})` : `Prazo ${task.dueDate}` })] : []),
        ...(subTotal ? [el('span', { text: `Subtarefas ${subDone}/${subTotal}` })] : []),
        ...((task.tags || []).map(tag => el('span', { text: `#${tag}` })))
    ]);

    const subList = el('div', { class: 'gp-subtasks' }, (task.subtasks || []).map(sub => {
        const cb = el('input', { type: 'checkbox' });
        cb.checked = Boolean(sub.done);
        cb.addEventListener('change', async () => {
            sub.done = cb.checked;
            logActivity(project, `Subtarefa "${sub.text}" ${sub.done ? 'concluída' : 'reaberta'}.`);
            await persist();
            render();
        });
        const delSub = el('button', { type: 'button', class: 'gp-btn gp-btn-sm', text: '×', title: 'Remover subtarefa' });
        delSub.style.marginLeft = 'auto';
        delSub.addEventListener('click', async () => {
            task.subtasks = task.subtasks.filter(s => s.id !== sub.id);
            await persist();
            render();
        });
        return el('label', { class: `gp-subtask-row ${sub.done ? 'done' : ''}`.trim() }, [cb, el('span', { text: sub.text }), delSub]);
    }));

    const subInput = el('input', { type: 'text', class: 'gp-input', placeholder: '+ subtarefa...' });
    const subBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-sm', text: 'OK' });
    async function addSub() {
        const val = subInput.value.trim();
        if (!val) return;
        if (!Array.isArray(task.subtasks)) task.subtasks = [];
        task.subtasks.push({ id: uid(), text: val, done: false });
        logActivity(project, `Subtarefa "${val}" adicionada em "${task.title}".`);
        await persist();
        render();
    }
    subBtn.addEventListener('click', addSub);
    subInput.addEventListener('keydown', e => { if (e.key === 'Enter') addSub(); });
    subList.append(el('div', { class: 'gp-subtask-add' }, [subInput, subBtn]));

    const statusSelect = el('select', { class: 'gp-select' }, STATUSES.map(s => {
        const opt = el('option', { value: s.id, text: s.label });
        if (s.id === task.status) opt.selected = true;
        return opt;
    }));
    statusSelect.style.padding = '3px 6px';
    statusSelect.style.fontSize = '11.5px';
    statusSelect.addEventListener('change', async () => {
        task.status = statusSelect.value;
        const lbl = STATUSES.find(s => s.id === task.status)?.label || task.status;
        logActivity(project, `"${task.title}" movida para ${lbl}.`);
        await persist();
        render();
    });

    const editBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-sm', text: 'Editar' });
    editBtn.addEventListener('click', () => openTaskModal(project, task));
    const delBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-danger gp-btn-sm', text: 'Excluir' });
    delBtn.addEventListener('click', async () => {
        project.tasks = project.tasks.filter(t => t.id !== task.id);
        logActivity(project, `Tarefa "${task.title}" excluída.`);
        await persist();
        render();
    });

    const card = el('article', { class: 'gp-task-card', draggable: 'true' }, [
        el('div', { class: 'gp-task-title', text: task.title }),
        meta,
        subList,
        el('div', { class: 'gp-task-actions' }, [
            statusSelect,
            el('div', { class: 'gp-views' }, [editBtn, delBtn])
        ])
    ]);
    card.addEventListener('dragstart', () => { state.dragTaskId = task.id; });
    card.addEventListener('dragend', () => { state.dragTaskId = null; });
    return card;
}

function renderMain() {
    const project = activeProject();
    if (!project) {
        const createBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-primary', text: 'Criar primeiro projeto' });
        createBtn.addEventListener('click', () => openProjectModal(null));
        main.replaceChildren(el('div', { class: 'gp-empty' }, [
            el('p', { text: 'Nenhum projeto cadastrado.' }),
            createBtn
        ]));
        return;
    }

    const stats = projectStats(project);
    const allTags = [...new Set((project.tasks || []).flatMap(t => t.tags || []))].sort();

    const editProjBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-sm', text: 'Editar projeto' });
    editProjBtn.addEventListener('click', () => openProjectModal(project));
    const delProjBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-danger gp-btn-sm', text: 'Excluir projeto' });
    delProjBtn.addEventListener('click', async () => {
        state.projects = state.projects.filter(p => p.id !== project.id);
        state.activeId = state.projects[0]?.id || null;
        await persist();
        render();
    });
    const newTaskBtn = el('button', { type: 'button', class: 'gp-btn gp-btn-success gp-btn-sm', text: '+ Nova tarefa' });
    newTaskBtn.addEventListener('click', () => openTaskModal(project));

    const fill = el('div', { class: 'gp-progress-fill' });
    fill.style.width = `${stats.pct}%`;

    const metaLine = [
        project.description || 'Sem descrição',
        project.deadline ? `Prazo: ${project.deadline}` : null,
        `${stats.done} de ${stats.total} concluídas`
    ].filter(Boolean).join(' · ');

    const headerCard = el('section', { class: 'gp-header-card' }, [
        el('div', { class: 'gp-top-row' }, [
            el('div', { class: 'gp-title-wrap' }, [
                el('h2', { text: project.name }),
                el('div', { class: 'gp-sub', text: metaLine })
            ]),
            el('div', { class: 'gp-toolbar' }, [newTaskBtn, editProjBtn, delProjBtn])
        ]),
        el('div', { class: 'gp-progress-row' }, [
            el('div', { class: 'gp-progress-track' }, [fill]),
            el('span', { class: 'gp-progress-pct', text: `${stats.pct}%` })
        ])
    ]);

    const searchInput = el('input', { type: 'search', class: 'gp-input gp-search', value: state.search, placeholder: 'Pesquisar tarefas ou etiquetas...' });
    searchInput.addEventListener('input', () => { state.search = searchInput.value; renderBodyOnly(); });

    const statusSel = el('select', { class: 'gp-select' }, [
        el('option', { value: 'all', text: 'Todos status' }),
        ...STATUSES.map(s => el('option', { value: s.id, text: s.label }))
    ]);
    statusSel.value = state.filterStatus;
    statusSel.addEventListener('change', () => { state.filterStatus = statusSel.value; renderBodyOnly(); });

    const prioSel = el('select', { class: 'gp-select' }, [
        el('option', { value: 'all', text: 'Todas prioridades' }),
        ...Object.entries(PRIORITIES).map(([k, v]) => el('option', { value: k, text: v.label }))
    ]);
    prioSel.value = state.filterPriority;
    prioSel.addEventListener('change', () => { state.filterPriority = prioSel.value; renderBodyOnly(); });

    const tagSel = el('select', { class: 'gp-select' }, [
        el('option', { value: 'all', text: 'Todas etiquetas' }),
        ...allTags.map(t => el('option', { value: t, text: `#${t}` }))
    ]);
    tagSel.value = state.filterTag;
    tagSel.addEventListener('change', () => { state.filterTag = tagSel.value; renderBodyOnly(); });

    const kanbanBtn = el('button', { type: 'button', class: `gp-btn gp-btn-sm ${state.view === 'kanban' ? 'active' : ''}`.trim(), text: 'Kanban' });
    const listBtn = el('button', { type: 'button', class: `gp-btn gp-btn-sm ${state.view === 'list' ? 'active' : ''}`.trim(), text: 'Lista' });
    const actBtn = el('button', { type: 'button', class: `gp-btn gp-btn-sm ${state.showActivity ? 'active' : ''}`.trim(), text: 'Histórico' });

    kanbanBtn.addEventListener('click', () => { state.view = 'kanban'; render(); });
    listBtn.addEventListener('click', () => { state.view = 'list'; render(); });
    actBtn.addEventListener('click', () => { state.showActivity = !state.showActivity; render(); });

    const toolbar = el('div', { class: 'gp-toolbar' }, [
        searchInput, statusSel, prioSel, tagSel,
        el('div', { class: 'gp-views' }, [kanbanBtn, listBtn, actBtn])
    ]);

    const bodySlot = el('div');

    function renderBodyOnly() {
        const shown = filteredTasks(project);
        if (state.view === 'kanban') {
            const cols = STATUSES.map(st => {
                const colTasks = shown.filter(t => t.status === st.id);
                const col = el('section', { class: 'gp-col' }, [
                    el('div', { class: 'gp-col-head' }, [
                        el('span', { text: st.label }),
                        el('span', { class: 'gp-col-count', text: String(colTasks.length) })
                    ]),
                    ...(colTasks.length
                        ? colTasks.map(t => buildTaskCard(project, t))
                        : [el('div', { class: 'gp-empty', text: 'Sem tarefas aqui.' })])
                ]);
                col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drag-over'); });
                col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
                col.addEventListener('drop', async e => {
                    e.preventDefault();
                    col.classList.remove('drag-over');
                    const dragged = project.tasks.find(t => t.id === state.dragTaskId);
                    if (dragged && dragged.status !== st.id) {
                        dragged.status = st.id;
                        logActivity(project, `"${dragged.title}" movida para ${st.label}.`);
                        await persist();
                        render();
                    }
                });
                return col;
            });
            bodySlot.replaceChildren(el('div', { class: 'gp-kanban' }, cols));
        } else {
            const head = el('div', { class: 'gp-list-row gp-list-head' }, [
                el('span', { text: 'Tarefa' }),
                el('span', { text: 'Status' }),
                el('span', { text: 'Prioridade' }),
                el('span', { text: 'Prazo' }),
                el('span', { text: 'Ações' })
            ]);
            const rows = shown.map(t => {
                const prio = PRIORITIES[t.priority] || PRIORITIES.medium;
                const statusSelect = el('select', { class: 'gp-select' }, STATUSES.map(s => {
                    const opt = el('option', { value: s.id, text: s.label });
                    if (s.id === t.status) opt.selected = true;
                    return opt;
                }));
                statusSelect.addEventListener('change', async () => {
                    t.status = statusSelect.value;
                    const lbl = STATUSES.find(s => s.id === t.status)?.label || t.status;
                    logActivity(project, `"${t.title}" movida para ${lbl}.`);
                    await persist();
                    render();
                });
                const edit = el('button', { type: 'button', class: 'gp-btn gp-btn-sm', text: 'Editar' });
                edit.addEventListener('click', () => openTaskModal(project, t));
                const del = el('button', { type: 'button', class: 'gp-btn gp-btn-danger gp-btn-sm', text: 'Excluir' });
                del.addEventListener('click', async () => {
                    project.tasks = project.tasks.filter(x => x.id !== t.id);
                    logActivity(project, `Tarefa "${t.title}" excluída.`);
                    await persist();
                    render();
                });
                const subInfo = (t.subtasks || []).length
                    ? ` · ${(t.subtasks || []).filter(s => s.done).length}/${t.subtasks.length} subtarefas`
                    : '';
                return el('div', { class: 'gp-list-row' }, [
                    el('div', {}, [
                        el('div', { class: 'gp-task-title', text: t.title }),
                        el('div', { class: 'gp-project-meta', text: `${(t.tags || []).map(x => `#${x}`).join(' ')}${subInfo}` })
                    ]),
                    statusSelect,
                    el('span', { class: prio.cls, text: prio.label }),
                    el('span', { class: isOverdue(t) ? 'gp-overdue' : '', text: t.dueDate || '—' }),
                    el('div', { class: 'gp-views' }, [edit, del])
                ]);
            });
            bodySlot.replaceChildren(el('div', { class: 'gp-list-table' }, [
                head,
                ...(rows.length ? rows : [el('div', { class: 'gp-empty', text: 'Nenhuma tarefa encontrada.' })])
            ]));
        }
    }

    renderBodyOnly();

    const parts = [headerCard, toolbar, bodySlot];
    if (state.showActivity) {
        const logs = (project.activity || []).map(item => el('li', { class: 'gp-activity-item' }, [
            el('span', { text: item.text }),
            el('span', { text: new Date(item.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) })
        ]));
        parts.push(el('section', { class: 'gp-activity-card' }, [
            el('strong', { text: `Histórico de atividades (${logs.length})` }),
            el('ul', { class: 'gp-activity-list' }, logs.length ? logs : [el('li', { class: 'gp-empty', text: 'Sem registros ainda.' })])
        ]));
    }
    main.replaceChildren(...parts);
}

function render() {
    renderSidebar();
    renderMain();
}

async function onInit() {
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && Array.isArray(saved.projects)) {
            state.projects = saved.projects;
            state.activeId = saved.activeId || saved.projects[0]?.id || null;
        } else {
            state.projects = defaultProjects();
            state.activeId = state.projects[0].id;
            await persist();
        }
    } catch (_) {
        state.projects = defaultProjects();
        state.activeId = state.projects[0].id;
    }
    render();
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
