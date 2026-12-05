const state = { amount: 120, tip: 10, people: 2 };

const root = document.createElement('div');
root.className = 'pg-app';

const amountField = document.createElement('div');
amountField.className = 'pg-field';
const amountLabel = document.createElement('label');
amountLabel.className = 'pg-label';
amountLabel.textContent = 'Valor da conta (R$)';
const amountInput = document.createElement('input');
amountInput.type = 'number';
amountInput.min = '0';
amountInput.step = '0.5';
amountInput.value = String(state.amount);
amountInput.className = 'pg-input';
amountField.append(amountLabel, amountInput);

const tipField = document.createElement('div');
tipField.className = 'pg-field';
const tipLabel = document.createElement('label');
tipLabel.className = 'pg-label';
tipLabel.textContent = 'Taxa de serviço';
const tipsRow = document.createElement('div');
tipsRow.className = 'pg-tips';
const tipBtns = [0, 10, 12, 15].map(pct => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pg-btn';
    btn.textContent = `${pct}%`;
    btn.addEventListener('click', () => {
        state.tip = pct;
        render();
    });
    tipsRow.append(btn);
    return { pct, btn };
});
tipField.append(tipLabel, tipsRow);

const peopleField = document.createElement('div');
peopleField.className = 'pg-field';
const peopleLabel = document.createElement('label');
peopleLabel.className = 'pg-label';
peopleLabel.textContent = 'Dividir entre';
const stepper = document.createElement('div');
stepper.className = 'pg-stepper';
const minus = document.createElement('button');
minus.type = 'button';
minus.className = 'pg-btn';
minus.textContent = '−';
minus.addEventListener('click', () => { state.people = Math.max(1, state.people - 1); render(); });
const peopleVal = document.createElement('span');
peopleVal.className = 'pg-stepper-val';
const plus = document.createElement('button');
plus.type = 'button';
plus.className = 'pg-btn';
plus.textContent = '+';
plus.addEventListener('click', () => { state.people = Math.min(50, state.people + 1); render(); });
const peopleText = document.createElement('span');
peopleText.className = 'pg-label';
peopleText.style.marginBottom = '0';
stepper.append(minus, peopleVal, plus, peopleText);
peopleField.append(peopleLabel, stepper);

const summary = document.createElement('div');
summary.className = 'pg-summary';
const perLabel = document.createElement('div');
perLabel.className = 'pg-per-person-label';
perLabel.textContent = 'Valor por pessoa';
const perVal = document.createElement('div');
perVal.className = 'pg-per-person';
const tipLine = document.createElement('div');
tipLine.className = 'pg-line';
const totalLine = document.createElement('div');
totalLine.className = 'pg-line';
summary.append(perLabel, perVal, tipLine, totalLine);

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function render() {
    const subtotal = Math.max(0, Number(amountInput.value) || 0);
    const tipAmt = subtotal * (state.tip / 100);
    const total = subtotal + tipAmt;
    const each = total / state.people;

    tipBtns.forEach(({ pct, btn }) => btn.classList.toggle('active', pct === state.tip));
    peopleVal.textContent = String(state.people);
    peopleText.textContent = state.people === 1 ? 'pessoa' : 'pessoas';
    perVal.textContent = brl.format(each);
    tipLine.replaceChildren(
        Object.assign(document.createElement('span'), { textContent: `Taxa (${state.tip}%)` }),
        Object.assign(document.createElement('strong'), { textContent: brl.format(tipAmt) })
    );
    totalLine.replaceChildren(
        Object.assign(document.createElement('span'), { textContent: 'Total geral' }),
        Object.assign(document.createElement('strong'), { textContent: brl.format(total) })
    );
}

amountInput.addEventListener('input', render);

root.append(amountField, tipField, peopleField, summary);
document.body.append(root);
render();
