const state = { total: 0, goal: 2000, log: [] };

const root = document.createElement('div');
root.className = 'pg-app';

const summary = document.createElement('div');
summary.className = 'pg-summary';
const totalEl = document.createElement('div');
totalEl.className = 'pg-total';
const goalEl = document.createElement('div');
goalEl.className = 'pg-goal';
const barWrap = document.createElement('div');
barWrap.className = 'pg-bar-wrap';
const bar = document.createElement('div');
bar.className = 'pg-bar';
barWrap.append(bar);
summary.append(totalEl, goalEl, barWrap);

const goalLabel = document.createElement('label');
goalLabel.className = 'pg-label';
goalLabel.textContent = 'Meta diária (ml)';
const goalRow = document.createElement('div');
goalRow.className = 'pg-row';
const goalInput = document.createElement('input');
goalInput.type = 'number';
goalInput.min = '500';
goalInput.step = '100';
goalInput.value = String(state.goal);
goalInput.className = 'pg-input';
function updateGoal() {
    const val = Number(goalInput.value);
    if (Number.isFinite(val) && val >= 200) {
        state.goal = Math.round(val);
        render();
    }
}
goalInput.addEventListener('input', updateGoal);
goalInput.addEventListener('change', updateGoal);
goalRow.append(goalInput);

const actions = document.createElement('div');
actions.className = 'pg-actions';
for (const ml of [200, 350, 500]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pg-btn pg-btn-primary';
    btn.textContent = `+${ml} ml`;
    btn.addEventListener('click', () => {
        state.total += ml;
        state.log.unshift({ ml, time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) });
        render();
    });
    actions.append(btn);
}

const subActions = document.createElement('div');
subActions.className = 'pg-sub-actions';
const undoBtn = document.createElement('button');
undoBtn.type = 'button';
undoBtn.className = 'pg-btn';
undoBtn.textContent = 'Desfazer';
undoBtn.addEventListener('click', () => {
    const last = state.log.shift();
    if (last) {
        state.total = Math.max(0, state.total - last.ml);
        render();
    }
});
const resetBtn = document.createElement('button');
resetBtn.type = 'button';
resetBtn.className = 'pg-btn';
resetBtn.textContent = 'Zerar dia';
resetBtn.addEventListener('click', () => {
    state.total = 0;
    state.log = [];
    render();
});
subActions.append(undoBtn, resetBtn);

const historyLabel = document.createElement('div');
historyLabel.className = 'pg-label';
historyLabel.textContent = 'Registros recentes';
const historyList = document.createElement('ul');
historyList.className = 'pg-history';

function render() {
    const pct = Math.min(100, Math.round((state.total / state.goal) * 100));
    totalEl.textContent = `${state.total} ml`;
    goalEl.textContent = `${pct}% da meta de ${state.goal} ml`;
    bar.style.width = `${pct}%`;
    undoBtn.disabled = state.log.length === 0;
    historyList.replaceChildren(...state.log.slice(0, 8).map(item => {
        const li = document.createElement('li');
        const amt = document.createElement('span');
        amt.textContent = `+${item.ml} ml`;
        const tm = document.createElement('span');
        tm.textContent = item.time;
        li.append(amt, tm);
        return li;
    }));
}

root.append(summary, goalLabel, goalRow, actions, subActions, historyLabel, historyList);
document.body.append(root);
render();
