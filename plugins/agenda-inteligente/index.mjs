const STORAGE_KEY = 'agenda_v1';

const MONTHS_PT = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];
const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const RECURRENCE_LABELS = {
    none: 'Não se repete',
    daily: 'Diário',
    weekly: 'Semanal',
    monthly: 'Mensal',
    yearly: 'Anual'
};
const REMINDER_OPTIONS = [
    { value: '', label: 'Sem lembrete' },
    { value: '0', label: 'Na hora do evento' },
    { value: '10', label: '10 minutos antes' },
    { value: '30', label: '30 minutos antes' },
    { value: '60', label: '1 hora antes' }
];

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function toISODate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function parseISODate(str) {
    const [y, m, d] = String(str).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

function addDaysISO(str, delta) {
    const d = parseISODate(str);
    d.setDate(d.getDate() + delta);
    return toISODate(d);
}

function formatDateBR(str) {
    const [y, m, d] = str.split('-');
    return `${d}/${m}/${y}`;
}

function defaultData() {
    const today = toISODate(new Date());
    const tomorrow = addDaysISO(today, 1);
    const inTwoDays = addDaysISO(today, 2);
    return {
        categories: [
            { id: 'cat-work', name: 'Trabalho', color: '#0277bd' },
            { id: 'cat-personal', name: 'Pessoal', color: '#00897b' },
            { id: 'cat-health', name: 'Saúde', color: '#e53935' },
            { id: 'cat-study', name: 'Estudos', color: '#8e24aa' },
            { id: 'cat-other', name: 'Outros', color: '#fb8c00' }
        ],
        events: [
            {
                id: uid(),
                title: 'Reunião de alinhamento',
                date: today,
                startTime: '09:30',
                endTime: '10:30',
                allDay: false,
                categoryId: 'cat-work',
                description: 'Revisão de metas da semana e próximos passos.',
                recurrence: 'weekly',
                recurrenceEnd: '',
                reminderMinutes: 10
            },
            {
                id: uid(),
                title: 'Caminhada no parque',
                date: today,
                startTime: '18:00',
                endTime: '19:00',
                allDay: false,
                categoryId: 'cat-health',
                description: 'Treino leve ao ar livre.',
                recurrence: 'none',
                recurrenceEnd: '',
                reminderMinutes: 30
            },
            {
                id: uid(),
                title: 'Bloco de estudos',
                date: tomorrow,
                startTime: '20:00',
                endTime: '21:30',
                allDay: false,
                categoryId: 'cat-study',
                description: 'Leitura técnica e prática.',
                recurrence: 'none',
                recurrenceEnd: '',
                reminderMinutes: 10
            },
            {
                id: uid(),
                title: 'Dia sem reuniões',
                date: inTwoDays,
                startTime: '09:00',
                endTime: '18:00',
                allDay: true,
                categoryId: 'cat-personal',
                description: 'Foco profundo em tarefas prioritárias.',
                recurrence: 'none',
                recurrenceEnd: '',
                reminderMinutes: null
            }
        ],
        dismissedReminders: {}
    };
}

const state = {
    view: 'month', // 'month' | 'week' | 'day'
    cursorDate: toISODate(new Date()),
    selectedDate: toISODate(new Date()),
    filterCategory: 'all',
    search: '',
    snoozedUntil: {},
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
    return state.data.categories.find(c => c.id === id) || { id: 'cat-other', name: 'Geral', color: '#0277bd' };
}

function occursOnDate(ev, dateStr) {
    if (dateStr < ev.date) return false;
    if (ev.recurrenceEnd && dateStr > ev.recurrenceEnd) return false;
    const rec = ev.recurrence || 'none';
    if (rec === 'none') return ev.date === dateStr;
    if (rec === 'daily') return true;

    const start = parseISODate(ev.date);
    const cur = parseISODate(dateStr);

    if (rec === 'weekly') return start.getDay() === cur.getDay();
    if (rec === 'monthly') return start.getDate() === cur.getDate();
    if (rec === 'yearly') return start.getDate() === cur.getDate() && start.getMonth() === cur.getMonth();
    return false;
}

function eventsForRange(startStr, endStr) {
    const q = state.search.trim().toLowerCase();
    const filteredEvents = state.data.events.filter(ev => {
        if (state.filterCategory !== 'all' && ev.categoryId !== state.filterCategory) return false;
        if (q) {
            const hay = `${ev.title} ${ev.description || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const map = {};
    let cur = startStr;
    let guard = 0;
    while (cur <= endStr && guard < 120) {
        const list = [];
        for (const ev of filteredEvents) {
            if (occursOnDate(ev, cur)) {
                list.push({ ...ev, occDate: cur });
            }
        }
        list.sort((a, b) => {
            if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
            return (a.startTime || '00:00').localeCompare(b.startTime || '00:00');
        });
        map[cur] = list;
        cur = addDaysISO(cur, 1);
        guard++;
    }
    return map;
}

function monthBounds(dateStr) {
    const d = parseISODate(dateStr);
    const first = new Date(d.getFullYear(), d.getMonth(), 1);
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - first.getDay());
    const gridEnd = new Date(gridStart);
    gridEnd.setDate(gridStart.getDate() + 41);
    return {
        year: d.getFullYear(),
        month: d.getMonth(),
        gridStart: toISODate(gridStart),
        gridEnd: toISODate(gridEnd)
    };
}

function weekBounds(dateStr) {
    const d = parseISODate(dateStr);
    const start = new Date(d);
    start.setDate(d.getDate() - d.getDay());
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return {
        start: toISODate(start),
        end: toISODate(end)
    };
}

function periodTitle() {
    const d = parseISODate(state.cursorDate);
    if (state.view === 'month') {
        return `${MONTHS_PT[d.getMonth()]} de ${d.getFullYear()}`;
    }
    if (state.view === 'week') {
        const { start, end } = weekBounds(state.cursorDate);
        return `Semana ${formatDateBR(start).slice(0, 5)} – ${formatDateBR(end)}`;
    }
    return `${WEEKDAYS_SHORT[d.getDay()]}, ${d.getDate()} de ${MONTHS_PT[d.getMonth()]} de ${d.getFullYear()}`;
}

function navigate(dir) {
    const d = parseISODate(state.cursorDate);
    if (state.view === 'month') {
        d.setMonth(d.getMonth() + dir);
        state.cursorDate = toISODate(d);
    } else if (state.view === 'week') {
        state.cursorDate = addDaysISO(state.cursorDate, dir * 7);
    } else {
        state.cursorDate = addDaysISO(state.cursorDate, dir);
        state.selectedDate = state.cursorDate;
    }
    render();
}

function activeReminders() {
    const now = new Date();
    const today = toISODate(now);
    const tomorrow = addDaysISO(today, 1);
    const occMap = eventsForRange(today, tomorrow);
    const due = [];

    for (const dateStr of [today, tomorrow]) {
        for (const ev of (occMap[dateStr] || [])) {
            if (ev.reminderMinutes === null || ev.reminderMinutes === undefined || ev.reminderMinutes === '') continue;
            const key = `${ev.id}:${dateStr}`;
            if (state.data.dismissedReminders?.[key]) continue;
            const snoozed = state.snoozedUntil[key];
            if (snoozed && Date.now() < snoozed) continue;

            const timeStr = ev.allDay ? '09:00' : (ev.startTime || '09:00');
            const [y, m, d] = dateStr.split('-').map(Number);
            const [hh, mm] = timeStr.split(':').map(Number);
            const startMs = new Date(y, m - 1, d, hh, mm, 0).getTime();
            const triggerMs = startMs - Number(ev.reminderMinutes) * 60000;
            const endWindowMs = startMs + 60 * 60000;

            if (Date.now() >= triggerMs && Date.now() <= endWindowMs) {
                due.push({ ev, dateStr, key, startMs });
            }
        }
    }
    return due.sort((a, b) => a.startMs - b.startMs);
}

function upcomingRemindersList() {
    const today = toISODate(new Date());
    const end = addDaysISO(today, 6);
    const occMap = eventsForRange(today, end);
    const items = [];
    let cur = today;
    for (let i = 0; i < 7; i++) {
        for (const ev of (occMap[cur] || [])) {
            if (ev.reminderMinutes !== null && ev.reminderMinutes !== undefined && ev.reminderMinutes !== '') {
                items.push({ ev, dateStr: cur });
            }
        }
        cur = addDaysISO(cur, 1);
    }
    return items.slice(0, 6);
}

function openEventModal(existing = null, defaultDate = state.selectedDate, defaultHour = null) {
    const isEdit = Boolean(existing);
    const startDefault = defaultHour !== null ? `${String(defaultHour).padStart(2, '0')}:00` : (existing?.startTime || '09:00');
    const endDefault = defaultHour !== null ? `${String(Math.min(23, defaultHour + 1)).padStart(2, '0')}:00` : (existing?.endTime || '10:00');

    const titleIn = el('input', { type: 'text', class: 'ag-input', value: existing?.title || '', placeholder: 'Título do compromisso' });
    const dateIn = el('input', { type: 'date', class: 'ag-input', value: existing?.date || defaultDate });
    const catSel = el('select', { class: 'ag-select' },
        state.data.categories.map(c => {
            const opt = el('option', { value: c.id, text: c.name });
            if (c.id === (existing?.categoryId || state.data.categories[0]?.id)) opt.selected = true;
            return opt;
        })
    );

    const allDayIn = el('input', { type: 'checkbox' });
    allDayIn.checked = Boolean(existing?.allDay);

    const startIn = el('input', { type: 'time', class: 'ag-input', value: startDefault });
    const endIn = el('input', { type: 'time', class: 'ag-input', value: endDefault });

    const toggleTimeDisabled = () => {
        startIn.disabled = allDayIn.checked;
        endIn.disabled = allDayIn.checked;
    };
    toggleTimeDisabled();
    allDayIn.addEventListener('change', toggleTimeDisabled);

    const recSel = el('select', { class: 'ag-select' },
        Object.entries(RECURRENCE_LABELS).map(([k, label]) => {
            const opt = el('option', { value: k, text: label });
            if (k === (existing?.recurrence || 'none')) opt.selected = true;
            return opt;
        })
    );
    const recEndIn = el('input', { type: 'date', class: 'ag-input', value: existing?.recurrenceEnd || '' });

    const remSel = el('select', { class: 'ag-select' },
        REMINDER_OPTIONS.map(o => {
            const curVal = existing?.reminderMinutes === null || existing?.reminderMinutes === undefined ? '' : String(existing.reminderMinutes);
            const opt = el('option', { value: o.value, text: o.label });
            if (o.value === curVal) opt.selected = true;
            return opt;
        })
    );

    const descIn = el('textarea', { class: 'ag-textarea', rows: '3', placeholder: 'Detalhes, local ou observações...' });
    descIn.value = existing?.description || '';

    const errMsg = el('div', { class: 'ag-empty' });
    errMsg.style.color = '#b91c1c';
    errMsg.style.display = 'none';

    const close = () => back.remove();

    const save = async () => {
        const title = titleIn.value.trim();
        if (!title) {
            errMsg.textContent = 'Informe o título do compromisso.';
            errMsg.style.display = 'block';
            titleIn.focus();
            return;
        }
        const payload = {
            id: existing?.id || uid(),
            title,
            date: dateIn.value || defaultDate,
            startTime: startIn.value || '09:00',
            endTime: endIn.value || '10:00',
            allDay: allDayIn.checked,
            categoryId: catSel.value,
            recurrence: recSel.value,
            recurrenceEnd: recSel.value === 'none' ? '' : (recEndIn.value || ''),
            reminderMinutes: remSel.value === '' ? null : Number(remSel.value),
            description: descIn.value.trim()
        };
        if (isEdit) {
            const idx = state.data.events.findIndex(e => e.id === existing.id);
            if (idx >= 0) state.data.events[idx] = payload;
        } else {
            state.data.events.push(payload);
        }
        state.selectedDate = payload.date;
        await persist();
        close();
        render();
    };

    const footLeft = [];
    if (isEdit) {
        const delBtn = el('button', { type: 'button', class: 'ag-btn ag-btn-danger', text: 'Excluir' });
        delBtn.addEventListener('click', async () => {
            state.data.events = state.data.events.filter(e => e.id !== existing.id);
            await persist();
            close();
            render();
        });
        footLeft.push(delBtn);
    }

    const cancelBtn = el('button', { type: 'button', class: 'ag-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', close);
    const saveBtn = el('button', { type: 'button', class: 'ag-btn ag-btn-primary', text: isEdit ? 'Salvar alterações' : 'Criar evento' });
    saveBtn.addEventListener('click', save);

    const closeX = el('button', { type: 'button', class: 'ag-btn ag-btn-sm', text: '✕' });
    closeX.addEventListener('click', close);

    const modal = el('div', { class: 'ag-modal' }, [
        el('div', { class: 'ag-modal-head' }, [
            el('h3', { text: isEdit ? 'Editar compromisso' : 'Novo compromisso' }),
            closeX
        ]),
        el('div', { class: 'ag-field' }, [el('label', { text: 'Título' }), titleIn]),
        el('div', { class: 'ag-row-2' }, [
            el('div', { class: 'ag-field' }, [el('label', { text: 'Data' }), dateIn]),
            el('div', { class: 'ag-field' }, [el('label', { text: 'Categoria' }), catSel])
        ]),
        el('label', { class: 'ag-check-row' }, [allDayIn, el('span', { text: 'Evento o dia inteiro' })]),
        el('div', { class: 'ag-row-2' }, [
            el('div', { class: 'ag-field' }, [el('label', { text: 'Início' }), startIn]),
            el('div', { class: 'ag-field' }, [el('label', { text: 'Término' }), endIn])
        ]),
        el('div', { class: 'ag-row-2' }, [
            el('div', { class: 'ag-field' }, [el('label', { text: 'Recorrência' }), recSel]),
            el('div', { class: 'ag-field' }, [el('label', { text: 'Repetir até (opcional)' }), recEndIn])
        ]),
        el('div', { class: 'ag-field' }, [el('label', { text: 'Lembrete interno' }), remSel]),
        el('div', { class: 'ag-field' }, [el('label', { text: 'Descrição' }), descIn]),
        errMsg,
        el('div', { class: 'ag-modal-foot' }, [
            ...footLeft,
            el('div', { class: 'ag-modal-foot-right' }, [cancelBtn, saveBtn])
        ])
    ]);

    const back = el('div', { class: 'ag-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    titleIn.focus();
}

function openCategoriesModal() {
    const nameIn = el('input', { type: 'text', class: 'ag-input', placeholder: 'Nova categoria (ex: Viagens)' });
    const colorIn = el('input', { type: 'color', class: 'ag-input', value: '#00897b' });
    colorIn.style.width = '48px';
    colorIn.style.padding = '2px';
    colorIn.style.height = '34px';

    const listBox = el('div', { class: 'ag-side-list' });

    const drawList = () => {
        listBox.replaceChildren();
        for (const c of state.data.categories) {
            const dot = el('span', { class: 'ag-dot' });
            dot.style.backgroundColor = c.color;
            const row = el('div', { class: 'ag-cat-row' }, [
                el('div', { class: 'ag-cat-left' }, [dot, el('span', { text: c.name })])
            ]);
            if (state.data.categories.length > 1) {
                const del = el('button', { type: 'button', class: 'ag-btn ag-btn-sm ag-btn-danger', text: 'Remover' });
                del.addEventListener('click', async () => {
                    const fallback = state.data.categories.find(x => x.id !== c.id)?.id || 'cat-other';
                    state.data.categories = state.data.categories.filter(x => x.id !== c.id);
                    for (const ev of state.data.events) {
                        if (ev.categoryId === c.id) ev.categoryId = fallback;
                    }
                    if (state.filterCategory === c.id) state.filterCategory = 'all';
                    await persist();
                    drawList();
                    render();
                });
                row.append(del);
            }
            listBox.append(row);
        }
    };
    drawList();

    const addBtn = el('button', { type: 'button', class: 'ag-btn ag-btn-primary', text: 'Adicionar' });
    addBtn.addEventListener('click', async () => {
        const name = nameIn.value.trim();
        if (!name) return;
        state.data.categories.push({ id: uid(), name, color: colorIn.value || '#0277bd' });
        nameIn.value = '';
        await persist();
        drawList();
        render();
    });

    const closeBtn = el('button', { type: 'button', class: 'ag-btn', text: 'Fechar' });
    const close = () => back.remove();
    closeBtn.addEventListener('click', close);

    const addRow = el('div', { class: 'ag-nav-group' }, [nameIn, colorIn, addBtn]);
    nameIn.style.flex = '1';

    const modal = el('div', { class: 'ag-modal' }, [
        el('div', { class: 'ag-modal-head' }, [
            el('h3', { text: 'Categorias e Cores' }),
            closeBtn
        ]),
        addRow,
        listBox
    ]);

    const back = el('div', { class: 'ag-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
}

function makePill(ev) {
    const cat = catById(ev.categoryId);
    const label = ev.allDay ? ev.title : `${ev.startTime} ${ev.title}`;
    const pill = el('div', { class: 'ag-ev-pill', title: label, text: label });
    pill.style.borderLeftColor = cat.color;
    pill.addEventListener('click', (e) => {
        e.stopPropagation();
        const master = state.data.events.find(x => x.id === ev.id) || ev;
        openEventModal(master);
    });
    return pill;
}

function renderMonthView(today) {
    const { month, gridStart, gridEnd } = monthBounds(state.cursorDate);
    const occMap = eventsForRange(gridStart, gridEnd);

    const head = el('div', { class: 'ag-month-head' }, WEEKDAYS_SHORT.map(d => el('div', { text: d })));
    const grid = el('div', { class: 'ag-month-grid' });

    let cur = gridStart;
    for (let i = 0; i < 42; i++) {
        const dObj = parseISODate(cur);
        const dateStr = cur;
        const cellClasses = ['ag-day-cell'];
        if (dObj.getMonth() !== month) cellClasses.push('outside');
        if (dateStr === today) cellClasses.push('today');
        if (dateStr === state.selectedDate) cellClasses.push('selected');

        const addBtn = el('button', { type: 'button', class: 'ag-day-add', text: '+', title: 'Adicionar evento neste dia' });
        addBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            state.selectedDate = dateStr;
            openEventModal(null, dateStr);
        });

        const cell = el('div', { class: cellClasses.join(' ') }, [
            el('div', { class: 'ag-day-top' }, [
                el('span', { class: 'ag-day-num', text: String(dObj.getDate()) }),
                addBtn
            ])
        ]);

        const list = occMap[dateStr] || [];
        list.slice(0, 3).forEach(ev => cell.append(makePill(ev)));
        if (list.length > 3) {
            cell.append(el('div', { class: 'ag-ev-more', text: `+${list.length - 3} mais` }));
        }

        cell.addEventListener('click', () => {
            state.selectedDate = dateStr;
            render();
        });

        grid.append(cell);
        cur = addDaysISO(cur, 1);
    }

    return el('div', { class: 'ag-main-card' }, [head, grid]);
}

function renderWeekView(today) {
    const { start, end } = weekBounds(state.cursorDate);
    const occMap = eventsForRange(start, end);
    const grid = el('div', { class: 'ag-week-grid' });

    let cur = start;
    for (let i = 0; i < 7; i++) {
        const dateStr = cur;
        const dObj = parseISODate(dateStr);
        const head = el('div', { class: `ag-week-col-head${dateStr === today ? ' today' : ''}` }, [
            el('div', { class: 'ag-week-col-name', text: WEEKDAYS_SHORT[dObj.getDay()] }),
            el('div', { class: 'ag-week-col-date', text: `${dObj.getDate()}/${String(dObj.getMonth() + 1).padStart(2, '0')}` })
        ]);
        head.addEventListener('click', () => {
            state.selectedDate = dateStr;
            openEventModal(null, dateStr);
        });

        const body = el('div', { class: 'ag-week-col-body' });
        const list = occMap[dateStr] || [];
        if (!list.length) {
            const empty = el('div', { class: 'ag-empty', text: 'Livre' });
            empty.style.textAlign = 'center';
            body.append(empty);
        } else {
            for (const ev of list) {
                const cat = catById(ev.categoryId);
                const timeText = ev.allDay ? 'Dia inteiro' : `${ev.startTime} – ${ev.endTime}`;
                const card = el('div', { class: 'ag-week-ev' }, [
                    el('div', { class: 'ag-week-ev-time', text: `${timeText}${ev.recurrence !== 'none' ? ' • ↻' : ''}` }),
                    el('div', { class: 'ag-week-ev-title', text: ev.title })
                ]);
                card.style.borderLeftColor = cat.color;
                card.addEventListener('click', () => {
                    const master = state.data.events.find(x => x.id === ev.id) || ev;
                    openEventModal(master);
                });
                body.append(card);
            }
        }

        grid.append(el('div', { class: 'ag-week-col' }, [head, body]));
        cur = addDaysISO(cur, 1);
    }

    return el('div', { class: 'ag-main-card' }, [grid]);
}

function renderDayView() {
    const dateStr = state.cursorDate;
    const occMap = eventsForRange(dateStr, dateStr);
    const list = occMap[dateStr] || [];

    const allDayEvents = list.filter(e => e.allDay);
    const timedEvents = list.filter(e => !e.allDay);

    const allDayStrip = el('div', { class: 'ag-allday-strip' }, [
        el('strong', { text: 'Dia inteiro:' })
    ]);
    if (!allDayEvents.length) {
        allDayStrip.append(el('span', { class: 'ag-empty', text: 'Nenhum evento de dia inteiro' }));
    } else {
        allDayEvents.forEach(ev => allDayStrip.append(makePill(ev)));
    }

    const hourList = el('div', { class: 'ag-hour-list' });
    for (let h = 6; h <= 23; h++) {
        const hh = String(h).padStart(2, '0');
        const matching = timedEvents.filter(ev => Number((ev.startTime || '09:00').split(':')[0]) === h);

        const slot = el('div', { class: 'ag-hour-slot' });
        slot.addEventListener('click', () => openEventModal(null, dateStr, h));

        for (const ev of matching) {
            const cat = catById(ev.categoryId);
            const card = el('div', { class: 'ag-day-ev-card' }, [
                el('div', {}, [
                    el('div', { class: 'ag-week-ev-title', text: ev.title }),
                    el('div', { class: 'ag-week-ev-time', text: `${ev.startTime} – ${ev.endTime} • ${cat.name}${ev.recurrence !== 'none' ? ` • ${RECURRENCE_LABELS[ev.recurrence]}` : ''}` })
                ]),
                ev.reminderMinutes !== null && ev.reminderMinutes !== undefined
                    ? el('span', { class: 'ag-chip', text: `🔔 ${ev.reminderMinutes}m` })
                    : el('span', {})
            ]);
            card.style.borderLeftColor = cat.color;
            card.addEventListener('click', (e) => {
                e.stopPropagation();
                const master = state.data.events.find(x => x.id === ev.id) || ev;
                openEventModal(master);
            });
            slot.append(card);
        }

        hourList.append(el('div', { class: 'ag-hour-row' }, [
            el('div', { class: 'ag-hour-label', text: `${hh}:00` }),
            slot
        ]));
    }

    return el('div', { class: 'ag-main-card ag-day-view' }, [allDayStrip, hourList]);
}

function renderSidebar() {
    const selectedMap = eventsForRange(state.selectedDate, state.selectedDate);
    const dayEvents = selectedMap[state.selectedDate] || [];

    const dayList = el('div', { class: 'ag-side-list' });
    if (!dayEvents.length) {
        dayList.append(el('div', { class: 'ag-empty', text: 'Nenhum compromisso para esta data.' }));
    } else {
        for (const ev of dayEvents) {
            const cat = catById(ev.categoryId);
            const item = el('div', { class: 'ag-side-item' }, [
                el('div', { class: 'ag-side-item-title', text: ev.title }),
                el('div', {
                    class: 'ag-side-item-meta',
                    text: `${ev.allDay ? 'Dia inteiro' : `${ev.startTime} – ${ev.endTime}`} • ${cat.name}${ev.recurrence !== 'none' ? ` • ${RECURRENCE_LABELS[ev.recurrence]}` : ''}`
                })
            ]);
            item.style.borderLeftColor = cat.color;
            item.addEventListener('click', () => {
                const master = state.data.events.find(x => x.id === ev.id) || ev;
                openEventModal(master);
            });
            dayList.append(item);
        }
    }

    const addOnSelected = el('button', { type: 'button', class: 'ag-btn ag-btn-sm', text: `+ Agendar em ${formatDateBR(state.selectedDate)}` });
    addOnSelected.addEventListener('click', () => openEventModal(null, state.selectedDate));

    const reminders = upcomingRemindersList();
    const remList = el('div', { class: 'ag-side-list' });
    if (!reminders.length) {
        remList.append(el('div', { class: 'ag-empty', text: 'Nenhum lembrete nos próximos 7 dias.' }));
    } else {
        for (const { ev, dateStr } of reminders) {
            const cat = catById(ev.categoryId);
            const item = el('div', { class: 'ag-side-item' }, [
                el('div', { class: 'ag-side-item-title', text: `🔔 ${ev.title}` }),
                el('div', {
                    class: 'ag-side-item-meta',
                    text: `${formatDateBR(dateStr)} ${ev.allDay ? '09:00' : ev.startTime} • ${ev.reminderMinutes} min antes`
                })
            ]);
            item.style.borderLeftColor = cat.color;
            item.addEventListener('click', () => {
                const master = state.data.events.find(x => x.id === ev.id) || ev;
                openEventModal(master);
            });
            remList.append(item);
        }
    }

    return el('aside', { class: 'ag-sidebar' }, [
        el('div', { class: 'ag-side-card' }, [
            el('h3', { text: `Compromissos • ${formatDateBR(state.selectedDate)}` }),
            dayList,
            addOnSelected
        ]),
        el('div', { class: 'ag-side-card' }, [
            el('h3', { text: 'Próximos lembretes' }),
            remList
        ])
    ]);
}

function renderRemindersBar() {
    const due = activeReminders();
    if (!due.length) return null;
    const bar = el('div', { class: 'ag-reminders-bar' });
    for (const { ev, dateStr, key } of due) {
        const snoozeBtn = el('button', { type: 'button', class: 'ag-btn ag-btn-sm', text: 'Adiar 10 min' });
        snoozeBtn.addEventListener('click', () => {
            state.snoozedUntil[key] = Date.now() + 10 * 60000;
            render();
        });
        const dismissBtn = el('button', { type: 'button', class: 'ag-btn ag-btn-sm', text: 'Dispensar' });
        dismissBtn.addEventListener('click', async () => {
            state.data.dismissedReminders = state.data.dismissedReminders || {};
            state.data.dismissedReminders[key] = true;
            await persist();
            render();
        });

        bar.append(el('div', { class: 'ag-reminder-alert' }, [
            el('div', { class: 'ag-reminder-info' }, [
                el('div', { class: 'ag-reminder-title', text: `🔔 Lembrete: ${ev.title}` }),
                el('div', {
                    class: 'ag-reminder-meta',
                    text: `${formatDateBR(dateStr)} • ${ev.allDay ? 'Dia inteiro' : `${ev.startTime} – ${ev.endTime}`} (${catById(ev.categoryId).name})`
                })
            ]),
            el('div', { class: 'ag-reminder-actions' }, [snoozeBtn, dismissBtn])
        ]));
    }
    return bar;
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
    const today = toISODate(new Date());

    const prevBtn = el('button', { type: 'button', class: 'ag-btn', text: '◀' });
    prevBtn.addEventListener('click', () => navigate(-1));

    const todayBtn = el('button', { type: 'button', class: 'ag-btn', text: 'Hoje' });
    todayBtn.addEventListener('click', () => {
        state.cursorDate = today;
        state.selectedDate = today;
        render();
    });

    const nextBtn = el('button', { type: 'button', class: 'ag-btn', text: '▶' });
    nextBtn.addEventListener('click', () => navigate(1));

    const views = [
        { id: 'month', label: 'Mensal' },
        { id: 'week', label: 'Semanal' },
        { id: 'day', label: 'Diária' }
    ];
    const viewSwitch = el('div', { class: 'ag-segmented' }, views.map(v => {
        const b = el('button', { type: 'button', class: `ag-seg-btn${state.view === v.id ? ' active' : ''}`, text: v.label });
        b.addEventListener('click', () => {
            state.view = v.id;
            if (v.id === 'day') state.cursorDate = state.selectedDate;
            render();
        });
        return b;
    }));

    const catsBtn = el('button', { type: 'button', class: 'ag-btn', text: 'Categorias' });
    catsBtn.addEventListener('click', openCategoriesModal);

    const newBtn = el('button', { type: 'button', class: 'ag-btn ag-btn-primary', text: '+ Novo evento' });
    newBtn.addEventListener('click', () => openEventModal(null, state.selectedDate));

    const header = el('header', { class: 'ag-header' }, [
        el('div', { class: 'ag-nav-group' }, [
            prevBtn, todayBtn, nextBtn,
            el('h2', { class: 'ag-title', text: periodTitle() })
        ]),
        el('div', { class: 'ag-nav-group' }, [viewSwitch, catsBtn, newBtn])
    ]);

    const filterChips = el('div', { class: 'ag-filters' });
    const allChip = el('button', { type: 'button', class: `ag-chip${state.filterCategory === 'all' ? ' active' : ''}`, text: 'Todas' });
    allChip.addEventListener('click', () => { state.filterCategory = 'all'; render(); });
    filterChips.append(allChip);

    for (const c of state.data.categories) {
        const dot = el('span', { class: 'ag-dot' });
        dot.style.backgroundColor = c.color;
        const chip = el('button', {
            type: 'button',
            class: `ag-chip${state.filterCategory === c.id ? ' active' : ''}`
        }, [dot, el('span', { text: c.name })]);
        chip.addEventListener('click', () => {
            state.filterCategory = state.filterCategory === c.id ? 'all' : c.id;
            render();
        });
        filterChips.append(chip);
    }

    const searchIn = el('input', {
        type: 'search',
        class: 'ag-input ag-search',
        value: state.search,
        placeholder: 'Pesquisar eventos...'
    });
    searchIn.addEventListener('input', () => {
        const pos = searchIn.selectionStart;
        state.search = searchIn.value;
        render();
        const nextSearch = document.querySelector('.ag-search');
        if (nextSearch) {
            nextSearch.focus();
            if (typeof pos === 'number') nextSearch.setSelectionRange(pos, pos);
        }
    });

    const toolbar = el('div', { class: 'ag-toolbar' }, [filterChips, searchIn]);

    const remindersBar = renderRemindersBar();
    const mainView = state.view === 'month'
        ? renderMonthView(today)
        : state.view === 'week'
            ? renderWeekView(today)
            : renderDayView();

    const appChildren = [header, toolbar];
    if (remindersBar) appChildren.push(remindersBar);
    appChildren.push(el('div', { class: 'ag-layout' }, [mainView, renderSidebar()]));

    const container = el('div', { class: 'ag-app' }, appChildren);
    root.replaceChildren(container);
}

let initialized = false;
async function initPlugin() {
    if (initialized) return;
    initialized = true;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && Array.isArray(saved.events) && Array.isArray(saved.categories)) {
            state.data = {
                categories: saved.categories,
                events: saved.events,
                dismissedReminders: saved.dismissedReminders || {}
            };
        } else {
            await persist();
        }
    } catch {
        // fallback to defaults
    }
    render();
    setInterval(() => {
        if (!document.querySelector('.ag-modal-back')) render();
    }, 20000);
}

document.addEventListener('pluggeding:init', initPlugin);
if (window.pluggeding?.initialized) initPlugin();
