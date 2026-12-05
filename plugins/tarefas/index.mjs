const state = {
    filter: 'all',
    nextId: 3,
    tasks: [
        { id: 1, text: 'Testar instalação na loja Pluggeding', done: true },
        { id: 2, text: 'Adicionar novas tarefas por aqui', done: false }
    ]
};

const root = document.createElement('div');
root.className = 'pg-app';

const form = document.createElement('div');
form.className = 'pg-form';
const input = document.createElement('input');
input.type = 'text';
input.className = 'pg-input';
input.placeholder = 'Nova tarefa...';
const addBtn = document.createElement('button');
addBtn.type = 'button';
addBtn.className = 'pg-btn pg-btn-primary';
addBtn.textContent = 'Adicionar';
form.append(input, addBtn);

const filters = document.createElement('div');
filters.className = 'pg-filters';
const filterBtns = [['all', 'Todas'], ['pending', 'Pendentes'], ['done', 'Feitas']].map(([id, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pg-filter';
    btn.textContent = label;
    btn.addEventListener('click', () => { state.filter = id; render(); });
    filters.append(btn);
    return { id, btn };
});

const list = document.createElement('ul');
list.className = 'pg-list';

const footer = document.createElement('div');
footer.className = 'pg-footer';
const countEl = document.createElement('span');
const clearBtn = document.createElement('button');
clearBtn.type = 'button';
clearBtn.className = 'pg-btn';
clearBtn.textContent = 'Limpar feitas';
clearBtn.addEventListener('click', () => {
    state.tasks = state.tasks.filter(t => !t.done);
    render();
});
footer.append(countEl, clearBtn);

function addTask() {
    const text = input.value.trim();
    if (!text) {
        input.focus();
        return;
    }
    state.tasks.unshift({ id: state.nextId++, text, done: false });
    input.value = '';
    if (state.filter === 'done') state.filter = 'all';
    render();
    input.focus();
}

addBtn.addEventListener('click', addTask);
input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
        e.preventDefault();
        addTask();
    }
});

function render() {
    filterBtns.forEach(({ id, btn }) => btn.classList.toggle('active', id === state.filter));
    const shown = state.tasks.filter(t => {
        if (state.filter === 'pending') return !t.done;
        if (state.filter === 'done') return t.done;
        return true;
    });

    if (!shown.length) {
        const empty = document.createElement('li');
        empty.className = 'pg-empty';
        empty.textContent = 'Nenhuma tarefa nesta lista.';
        list.replaceChildren(empty);
    } else {
        list.replaceChildren(...shown.map(task => {
            const li = document.createElement('li');
            li.className = `pg-item ${task.done ? 'done' : ''}`.trim();
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = task.done;
            cb.addEventListener('change', () => { task.done = cb.checked; render(); });
            const span = document.createElement('span');
            span.className = 'pg-item-text';
            span.textContent = task.text;
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'pg-del';
            del.setAttribute('aria-label', 'Excluir tarefa');
            del.textContent = '×';
            del.addEventListener('click', () => {
                state.tasks = state.tasks.filter(t => t.id !== task.id);
                render();
            });
            li.append(cb, span, del);
            return li;
        }));
    }

    const pending = state.tasks.filter(t => !t.done).length;
    countEl.textContent = `${pending} ${pending === 1 ? 'pendente' : 'pendentes'}`;
    clearBtn.disabled = !state.tasks.some(t => t.done);
}

root.append(form, filters, list, footer);
document.body.append(root);
render();
