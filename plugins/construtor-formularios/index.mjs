const STORAGE_KEY = 'forms_v1';

const FIELD_TYPES = [
    { type: 'text', label: 'Texto curto', badge: 'Texto' },
    { type: 'number', label: 'Número', badge: 'Número' },
    { type: 'date', label: 'Data', badge: 'Data' },
    { type: 'select', label: 'Lista de seleção', badge: 'Seleção' },
    { type: 'checkbox', label: 'Caixa de seleção', badge: 'Checkbox' },
    { type: 'textarea', label: 'Área de texto', badge: 'Texto longo' }
];

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function defaultForms() {
    const f1 = uid();
    const f2 = uid();
    const f3 = uid();
    const f4 = uid();
    return [
        {
            id: uid(),
            title: 'Pesquisa de Satisfação',
            description: 'Avalie sua experiência e envie sugestões de melhoria.',
            fields: [
                {
                    id: f1,
                    type: 'text',
                    label: 'Nome completo',
                    placeholder: 'Digite seu nome',
                    required: true,
                    minLength: 3,
                    maxLength: 80,
                    pattern: '',
                    errorMessage: 'Informe ao menos 3 caracteres.'
                },
                {
                    id: f2,
                    type: 'number',
                    label: 'Nota de 1 a 10',
                    placeholder: '10',
                    required: true,
                    min: 1,
                    max: 10,
                    errorMessage: 'A nota deve estar entre 1 e 10.'
                },
                {
                    id: f3,
                    type: 'select',
                    label: 'Área avaliada',
                    required: true,
                    options: ['Atendimento', 'Produto', 'Entrega', 'Suporte']
                },
                {
                    id: f4,
                    type: 'textarea',
                    label: 'Comentários',
                    placeholder: 'Conte mais detalhes...',
                    required: false,
                    minLength: null,
                    maxLength: 400,
                    errorMessage: ''
                }
            ],
            responses: [
                {
                    id: uid(),
                    submittedAt: new Date(Date.now() - 86400000).toISOString(),
                    values: {
                        [f1]: 'Marina Costa',
                        [f2]: 9,
                        [f3]: 'Produto',
                        [f4]: 'Interface muito prática e rápida.'
                    }
                }
            ]
        }
    ];
}

const state = {
    forms: defaultForms(),
    activeFormId: null,
    selectedFieldId: null,
    tab: 'builder', // 'builder' | 'preview' | 'responses'
    previewValues: {},
    previewErrors: {},
    responseSearch: '',
    flash: '',
    dragFieldId: null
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
    await window.pluggeding.storage.set(STORAGE_KEY, { forms: state.forms });
}

function activeForm() {
    let f = state.forms.find(x => x.id === state.activeFormId);
    if (!f && state.forms.length) {
        f = state.forms[0];
        state.activeFormId = f.id;
    }
    return f || null;
}

function showFlash(msg) {
    state.flash = msg;
    render();
    setTimeout(() => {
        if (state.flash === msg) {
            state.flash = '';
            render();
        }
    }, 2600);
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

function csvSafeCell(value) {
    let str = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
    if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
}

function buildCsv(form) {
    const headers = ['Data de Envio', ...form.fields.map(f => f.label)];
    const rows = form.responses.map(r => {
        const dt = new Date(r.submittedAt).toLocaleString('pt-BR');
        const cells = form.fields.map(f => {
            const v = r.values?.[f.id];
            if (f.type === 'checkbox') return v ? 'Sim' : 'Não';
            return v ?? '';
        });
        return [dt, ...cells].map(csvSafeCell).join(',');
    });
    return [headers.map(csvSafeCell).join(','), ...rows].join('\n');
}

function openCsvModal(form) {
    const csv = buildCsv(form);
    const ta = el('textarea', { class: 'fb-input fb-csv-ta', readonly: '' });
    ta.value = csv;

    const close = () => back.remove();
    const copyBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-primary', text: 'Copiar CSV' });
    copyBtn.addEventListener('click', () => {
        copyText(csv);
        copyBtn.textContent = 'Copiado!';
        setTimeout(() => { copyBtn.textContent = 'Copiar CSV'; }, 1500);
    });
    const closeBtn = el('button', { type: 'button', class: 'fb-btn', text: 'Fechar' });
    closeBtn.addEventListener('click', close);

    const modal = el('div', { class: 'fb-modal' }, [
        el('div', { class: 'fb-modal-head' }, [
            el('h3', { text: `Exportar respostas (${form.responses.length})` }),
            closeBtn
        ]),
        ta,
        el('div', { class: 'fb-row' }, [copyBtn])
    ]);
    const back = el('div', { class: 'fb-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
}

function createNewField(type) {
    const meta = FIELD_TYPES.find(t => t.type === type) || FIELD_TYPES[0];
    const base = {
        id: uid(),
        type,
        label: `Novo campo (${meta.badge})`,
        placeholder: '',
        required: false,
        errorMessage: ''
    };
    if (type === 'text' || type === 'textarea') {
        base.minLength = null;
        base.maxLength = null;
        base.pattern = '';
    } else if (type === 'number') {
        base.min = null;
        base.max = null;
    } else if (type === 'date') {
        base.min = '';
        base.max = '';
    } else if (type === 'select') {
        base.options = ['Opção 1', 'Opção 2', 'Opção 3'];
    }
    return base;
}

function moveField(form, index, delta) {
    const target = index + delta;
    if (target < 0 || target >= form.fields.length) return;
    const [item] = form.fields.splice(index, 1);
    form.fields.splice(target, 0, item);
}

function validatePreviewForm(form) {
    const errors = {};
    for (const field of form.fields) {
        const raw = state.previewValues[field.id];
        if (field.type === 'checkbox') {
            if (field.required && !raw) {
                errors[field.id] = field.errorMessage || 'Marque esta opção obrigatória.';
            }
            continue;
        }

        const str = raw === undefined || raw === null ? '' : String(raw).trim();
        if (field.required && !str) {
            errors[field.id] = field.errorMessage || 'Este campo é obrigatório.';
            continue;
        }
        if (!str) continue;

        if (field.type === 'text' || field.type === 'textarea') {
            if (field.minLength !== null && field.minLength !== '' && str.length < Number(field.minLength)) {
                errors[field.id] = field.errorMessage || `Mínimo de ${field.minLength} caracteres.`;
                continue;
            }
            if (field.maxLength !== null && field.maxLength !== '' && str.length > Number(field.maxLength)) {
                errors[field.id] = field.errorMessage || `Máximo de ${field.maxLength} caracteres.`;
                continue;
            }
            if (field.pattern) {
                try {
                    const re = new RegExp(field.pattern);
                    if (!re.test(str)) {
                        errors[field.id] = field.errorMessage || 'Formato inválido para este campo.';
                        continue;
                    }
                } catch {
                    // Ignore invalid regex configured by author
                }
            }
        } else if (field.type === 'number') {
            const num = Number(str);
            if (Number.isNaN(num)) {
                errors[field.id] = field.errorMessage || 'Informe um número válido.';
                continue;
            }
            if (field.min !== null && field.min !== '' && num < Number(field.min)) {
                errors[field.id] = field.errorMessage || `Valor mínimo: ${field.min}.`;
                continue;
            }
            if (field.max !== null && field.max !== '' && num > Number(field.max)) {
                errors[field.id] = field.errorMessage || `Valor máximo: ${field.max}.`;
                continue;
            }
        } else if (field.type === 'date') {
            if (field.min && str < field.min) {
                errors[field.id] = field.errorMessage || `Data mínima: ${field.min}.`;
                continue;
            }
            if (field.max && str > field.max) {
                errors[field.id] = field.errorMessage || `Data máxima: ${field.max}.`;
                continue;
            }
        }
    }
    return errors;
}

function renderFieldInspector(form, field) {
    if (!field) {
        return el('div', { class: 'fb-card' }, [
            el('h3', { text: 'Propriedades do campo' }),
            el('div', { class: 'fb-empty', text: 'Selecione um campo ao lado para configurar rótulo e validações.' })
        ]);
    }

    const labelIn = el('input', { type: 'text', class: 'fb-input', value: field.label });
    labelIn.addEventListener('change', async () => {
        field.label = labelIn.value.trim() || 'Campo sem título';
        await persist();
        render();
    });

    const reqIn = el('input', { type: 'checkbox' });
    reqIn.checked = Boolean(field.required);
    reqIn.addEventListener('change', async () => {
        field.required = reqIn.checked;
        await persist();
        render();
    });

    const errMsgIn = el('input', { type: 'text', class: 'fb-input', value: field.errorMessage || '', placeholder: 'Mensagem personalizada de erro' });
    errMsgIn.addEventListener('change', async () => {
        field.errorMessage = errMsgIn.value.trim();
        await persist();
    });

    const items = [
        el('h3', { text: `Configurar: ${FIELD_TYPES.find(t => t.type === field.type)?.badge || field.type}` }),
        el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Rótulo' }), labelIn]),
        el('label', { class: 'fb-check-row' }, [reqIn, el('span', { text: 'Campo obrigatório' })])
    ];

    if (field.type !== 'checkbox' && field.type !== 'select') {
        const phIn = el('input', { type: 'text', class: 'fb-input', value: field.placeholder || '' });
        phIn.addEventListener('change', async () => {
            field.placeholder = phIn.value;
            await persist();
            render();
        });
        items.push(el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Placeholder' }), phIn]));
    }

    if (field.type === 'text' || field.type === 'textarea') {
        const minIn = el('input', { type: 'number', class: 'fb-input', value: field.minLength ?? '', min: '0' });
        const maxIn = el('input', { type: 'number', class: 'fb-input', value: field.maxLength ?? '', min: '1' });
        const patIn = el('input', { type: 'text', class: 'fb-input', value: field.pattern || '', placeholder: 'Ex: ^[A-Z].*' });
        minIn.addEventListener('change', async () => { field.minLength = minIn.value === '' ? null : Number(minIn.value); await persist(); });
        maxIn.addEventListener('change', async () => { field.maxLength = maxIn.value === '' ? null : Number(maxIn.value); await persist(); });
        patIn.addEventListener('change', async () => { field.pattern = patIn.value.trim(); await persist(); });
        items.push(
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Mínimo de caracteres' }), minIn]),
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Máximo de caracteres' }), maxIn]),
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Regex de validação (opcional)' }), patIn])
        );
    } else if (field.type === 'number') {
        const minIn = el('input', { type: 'number', class: 'fb-input', value: field.min ?? '' });
        const maxIn = el('input', { type: 'number', class: 'fb-input', value: field.max ?? '' });
        minIn.addEventListener('change', async () => { field.min = minIn.value === '' ? null : Number(minIn.value); await persist(); });
        maxIn.addEventListener('change', async () => { field.max = maxIn.value === '' ? null : Number(maxIn.value); await persist(); });
        items.push(
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Valor mínimo' }), minIn]),
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Valor máximo' }), maxIn])
        );
    } else if (field.type === 'date') {
        const minIn = el('input', { type: 'date', class: 'fb-input', value: field.min || '' });
        const maxIn = el('input', { type: 'date', class: 'fb-input', value: field.max || '' });
        minIn.addEventListener('change', async () => { field.min = minIn.value; await persist(); });
        maxIn.addEventListener('change', async () => { field.max = maxIn.value; await persist(); });
        items.push(
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Data mínima' }), minIn]),
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Data máxima' }), maxIn])
        );
    } else if (field.type === 'select') {
        const optsTa = el('textarea', { class: 'fb-textarea', rows: '4', placeholder: 'Uma opção por linha' });
        optsTa.value = (field.options || []).join('\n');
        optsTa.addEventListener('change', async () => {
            const list = optsTa.value.split('\n').map(s => s.trim()).filter(Boolean);
            field.options = list.length ? list : ['Opção 1'];
            await persist();
            render();
        });
        items.push(el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Opções (uma por linha)' }), optsTa]));
    }

    items.push(el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Mensagem de erro customizada' }), errMsgIn]));

    return el('div', { class: 'fb-card' }, items);
}

function renderBuilderTab(form) {
    const paletteBtns = FIELD_TYPES.map(ft => {
        const b = el('button', { type: 'button', class: 'fb-palette-btn' }, [
            el('span', { text: ft.label }),
            el('span', { text: '+' })
        ]);
        b.addEventListener('click', async () => {
            const field = createNewField(ft.type);
            form.fields.push(field);
            state.selectedFieldId = field.id;
            await persist();
            render();
        });
        return b;
    });

    const paletteCard = el('div', { class: 'fb-card' }, [
        el('h3', { text: 'Adicionar campo' }),
        ...paletteBtns
    ]);

    const titleIn = el('input', { type: 'text', class: 'fb-input', value: form.title, placeholder: 'Título do formulário' });
    titleIn.addEventListener('change', async () => {
        form.title = titleIn.value.trim() || 'Formulário sem título';
        await persist();
        render();
    });

    const descIn = el('input', { type: 'text', class: 'fb-input', value: form.description || '', placeholder: 'Descrição do formulário' });
    descIn.addEventListener('change', async () => {
        form.description = descIn.value.trim();
        await persist();
    });

    const fieldsBox = el('div', { class: 'fb-fields-list' });
    if (!form.fields.length) {
        fieldsBox.append(el('div', { class: 'fb-empty', text: 'Adicione campos pela barra à esquerda.' }));
    } else {
        form.fields.forEach((field, idx) => {
            const typeMeta = FIELD_TYPES.find(t => t.type === field.type) || { badge: field.type };
            const upBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-sm', text: '↑', title: 'Mover acima' });
            upBtn.disabled = idx === 0;
            upBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                moveField(form, idx, -1);
                await persist();
                render();
            });

            const downBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-sm', text: '↓', title: 'Mover abaixo' });
            downBtn.disabled = idx === form.fields.length - 1;
            downBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                moveField(form, idx, 1);
                await persist();
                render();
            });

            const delBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-sm fb-btn-danger', text: 'Excluir' });
            delBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                form.fields = form.fields.filter(x => x.id !== field.id);
                if (state.selectedFieldId === field.id) state.selectedFieldId = form.fields[0]?.id || null;
                await persist();
                render();
            });

            const labelWrap = el('span', { class: 'fb-field-label', text: field.label });
            if (field.required) labelWrap.append(el('span', { class: 'fb-req', text: '*' }));

            const item = el('div', {
                class: `fb-field-item${state.selectedFieldId === field.id ? ' selected' : ''}`,
                draggable: 'true'
            }, [
                el('div', { class: 'fb-field-head' }, [
                    el('div', { class: 'fb-row' }, [
                        el('span', { class: 'fb-badge', text: typeMeta.badge }),
                        labelWrap
                    ]),
                    el('div', { class: 'fb-row' }, [upBtn, downBtn, delBtn])
                ])
            ]);

            item.addEventListener('click', () => {
                state.selectedFieldId = field.id;
                render();
            });
            item.addEventListener('dragstart', () => {
                state.dragFieldId = field.id;
                item.classList.add('dragging');
            });
            item.addEventListener('dragend', () => {
                state.dragFieldId = null;
                item.classList.remove('dragging');
            });
            item.addEventListener('dragover', (e) => e.preventDefault());
            item.addEventListener('drop', async (e) => {
                e.preventDefault();
                if (!state.dragFieldId || state.dragFieldId === field.id) return;
                const fromIdx = form.fields.findIndex(x => x.id === state.dragFieldId);
                const toIdx = form.fields.findIndex(x => x.id === field.id);
                if (fromIdx < 0 || toIdx < 0) return;
                const [moved] = form.fields.splice(fromIdx, 1);
                form.fields.splice(toIdx, 0, moved);
                state.dragFieldId = null;
                await persist();
                render();
            });

            fieldsBox.append(item);
        });
    }

    const canvasCard = el('div', { class: 'fb-card' }, [
        el('div', { class: 'fb-form-meta' }, [
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Título do formulário' }), titleIn]),
            el('div', { class: 'fb-field-ctrl' }, [el('label', { text: 'Descrição' }), descIn])
        ]),
        el('h3', { text: `Campos (${form.fields.length}) — clique para editar ou arraste para reordenar` }),
        fieldsBox
    ]);

    const selectedField = form.fields.find(x => x.id === state.selectedFieldId) || form.fields[0] || null;
    if (selectedField) state.selectedFieldId = selectedField.id;

    return el('div', { class: 'fb-builder-grid' }, [
        paletteCard,
        canvasCard,
        renderFieldInspector(form, selectedField)
    ]);
}

function renderPreviewTab(form) {
    const children = [
        el('h2', { class: 'fb-preview-title', text: form.title }),
        el('p', { class: 'fb-preview-desc', text: form.description || 'Preencha os campos abaixo.' })
    ];

    if (state.flash) {
        children.push(el('div', { class: 'fb-flash', text: state.flash }));
    }

    if (!form.fields.length) {
        children.push(el('div', { class: 'fb-empty', text: 'Este formulário ainda não possui campos configurados.' }));
        return el('div', { class: 'fb-preview-wrap' }, children);
    }

    for (const field of form.fields) {
        const val = state.previewValues[field.id];
        const err = state.previewErrors[field.id];

        if (field.type === 'checkbox') {
            const cb = el('input', { type: 'checkbox' });
            cb.checked = Boolean(val);
            cb.addEventListener('change', () => {
                state.previewValues[field.id] = cb.checked;
                delete state.previewErrors[field.id];
            });
            const lbl = el('label', { class: 'fb-check-row' }, [
                cb,
                el('span', { text: `${field.label}${field.required ? ' *' : ''}` })
            ]);
            const wrap = el('div', { class: 'fb-field-ctrl' }, [lbl]);
            if (err) wrap.append(el('div', { class: 'fb-err-text', text: err }));
            children.push(wrap);
            continue;
        }

        const labelNode = el('label', { text: field.label });
        if (field.required) labelNode.append(el('span', { class: 'fb-req', text: '*' }));

        let ctrl;
        if (field.type === 'textarea') {
            ctrl = el('textarea', { class: 'fb-textarea', rows: '3', placeholder: field.placeholder || '' });
            ctrl.value = val ?? '';
            ctrl.addEventListener('input', () => { state.previewValues[field.id] = ctrl.value; });
        } else if (field.type === 'select') {
            ctrl = el('select', { class: 'fb-select' }, [
                el('option', { value: '', text: 'Selecione uma opção...' }),
                ...(field.options || []).map(o => {
                    const opt = el('option', { value: o, text: o });
                    if (val === o) opt.selected = true;
                    return opt;
                })
            ]);
            ctrl.addEventListener('change', () => { state.previewValues[field.id] = ctrl.value; });
        } else {
            ctrl = el('input', {
                type: field.type,
                class: 'fb-input',
                value: val ?? '',
                placeholder: field.placeholder || ''
            });
            ctrl.addEventListener('input', () => { state.previewValues[field.id] = ctrl.value; });
        }

        const wrap = el('div', { class: 'fb-field-ctrl' }, [labelNode, ctrl]);
        if (err) wrap.append(el('div', { class: 'fb-err-text', text: err }));
        children.push(wrap);
    }

    const submitBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-primary', text: 'Enviar resposta' });
    submitBtn.addEventListener('click', async () => {
        const errors = validatePreviewForm(form);
        state.previewErrors = errors;
        if (Object.keys(errors).length) {
            render();
            return;
        }
        const values = {};
        for (const field of form.fields) {
            const v = state.previewValues[field.id];
            values[field.id] = field.type === 'checkbox'
                ? Boolean(v)
                : field.type === 'number' && v !== '' && v !== undefined
                    ? Number(v)
                    : (v ?? '');
        }
        form.responses.unshift({
            id: uid(),
            submittedAt: new Date().toISOString(),
            values
        });
        state.previewValues = {};
        state.previewErrors = {};
        await persist();
        showFlash('Resposta registrada com sucesso!');
    });

    const clearBtn = el('button', { type: 'button', class: 'fb-btn', text: 'Limpar' });
    clearBtn.addEventListener('click', () => {
        state.previewValues = {};
        state.previewErrors = {};
        render();
    });

    children.push(el('div', { class: 'fb-row' }, [submitBtn, clearBtn]));
    return el('div', { class: 'fb-preview-wrap' }, children);
}

function renderResponsesTab(form) {
    const q = state.responseSearch.trim().toLowerCase();
    const list = form.responses.filter(r => {
        if (!q) return true;
        return Object.values(r.values || {}).some(v => String(v).toLowerCase().includes(q));
    });

    const searchIn = el('input', {
        type: 'search',
        class: 'fb-input',
        value: state.responseSearch,
        placeholder: 'Filtrar respostas...'
    });
    searchIn.addEventListener('input', () => {
        const pos = searchIn.selectionStart;
        state.responseSearch = searchIn.value;
        render();
        const next = document.querySelector('.fb-resp-search');
        if (next) {
            next.focus();
            if (typeof pos === 'number') next.setSelectionRange(pos, pos);
        }
    });
    searchIn.classList.add('fb-resp-search');

    const csvBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-primary', text: 'Exportar CSV' });
    csvBtn.addEventListener('click', () => openCsvModal(form));

    const children = [
        el('div', { class: 'fb-topbar' }, [
            el('h3', { text: `Respostas recebidas (${list.length} de ${form.responses.length})` }),
            el('div', { class: 'fb-row' }, [searchIn, csvBtn])
        ])
    ];

    if (!list.length) {
        children.push(el('div', { class: 'fb-empty', text: 'Nenhuma resposta encontrada.' }));
        return el('div', { class: 'fb-card' }, children);
    }

    const headRow = el('tr', {}, [
        el('th', { text: 'Data' }),
        ...form.fields.map(f => el('th', { text: f.label })),
        el('th', { text: 'Ações' })
    ]);

    const bodyRows = list.map(r => {
        const delBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-sm fb-btn-danger', text: 'Excluir' });
        delBtn.addEventListener('click', async () => {
            form.responses = form.responses.filter(x => x.id !== r.id);
            await persist();
            render();
        });

        return el('tr', {}, [
            el('td', { text: new Date(r.submittedAt).toLocaleString('pt-BR') }),
            ...form.fields.map(f => {
                const v = r.values?.[f.id];
                const txt = f.type === 'checkbox' ? (v ? 'Sim' : 'Não') : String(v ?? '—');
                return el('td', { text: txt });
            }),
            el('td', {}, [delBtn])
        ]);
    });

    children.push(el('div', { class: 'fb-table-wrap' }, [
        el('table', { class: 'fb-table' }, [
            el('thead', {}, [headRow]),
            el('tbody', {}, bodyRows)
        ])
    ]));

    return el('div', { class: 'fb-card' }, children);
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
    const form = activeForm();

    const formSel = el('select', { class: 'fb-select' }, state.forms.map(f => {
        const opt = el('option', { value: f.id, text: `${f.title} (${f.responses.length})` });
        if (form && f.id === form.id) opt.selected = true;
        return opt;
    }));
    formSel.addEventListener('change', () => {
        state.activeFormId = formSel.value;
        state.selectedFieldId = null;
        state.previewValues = {};
        state.previewErrors = {};
        render();
    });

    const newFormBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-primary', text: '+ Novo formulário' });
    newFormBtn.addEventListener('click', async () => {
        const nf = {
            id: uid(),
            title: `Formulário ${state.forms.length + 1}`,
            description: 'Descreva o objetivo deste formulário.',
            fields: [createNewField('text')],
            responses: []
        };
        state.forms.unshift(nf);
        state.activeFormId = nf.id;
        state.selectedFieldId = nf.fields[0].id;
        state.tab = 'builder';
        state.previewValues = {};
        state.previewErrors = {};
        await persist();
        render();
    });

    const delFormBtn = el('button', { type: 'button', class: 'fb-btn fb-btn-danger', text: 'Excluir formulário' });
    delFormBtn.disabled = state.forms.length <= 1;
    delFormBtn.addEventListener('click', async () => {
        if (!form || state.forms.length <= 1) return;
        state.forms = state.forms.filter(f => f.id !== form.id);
        state.activeFormId = state.forms[0]?.id || null;
        state.selectedFieldId = null;
        await persist();
        render();
    });

    const tabs = [
        { id: 'builder', label: 'Construtor' },
        { id: 'preview', label: 'Pré-visualizar e Responder' },
        { id: 'responses', label: `Respostas (${form?.responses.length || 0})` }
    ].map(t => {
        const b = el('button', { type: 'button', class: `fb-tab${state.tab === t.id ? ' active' : ''}`, text: t.label });
        b.addEventListener('click', () => { state.tab = t.id; render(); });
        return b;
    });

    const topbar = el('div', { class: 'fb-topbar' }, [
        el('div', { class: 'fb-row' }, [formSel, newFormBtn, delFormBtn]),
        el('div', { class: 'fb-tabs' }, tabs)
    ]);

    const appChildren = [topbar];
    if (form) {
        if (state.tab === 'builder') appChildren.push(renderBuilderTab(form));
        else if (state.tab === 'preview') appChildren.push(renderPreviewTab(form));
        else appChildren.push(renderResponsesTab(form));
    }

    root.replaceChildren(el('div', { class: 'fb-app' }, appChildren));
}

let initialized = false;
async function initPlugin() {
    if (initialized) return;
    initialized = true;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && Array.isArray(saved.forms) && saved.forms.length) {
            state.forms = saved.forms;
        } else {
            await persist();
        }
    } catch {
        // fallback to defaults
    }
    state.activeFormId = state.forms[0]?.id || null;
    render();
}

document.addEventListener('pluggeding:init', initPlugin);
if (window.pluggeding?.initialized) initPlugin();
