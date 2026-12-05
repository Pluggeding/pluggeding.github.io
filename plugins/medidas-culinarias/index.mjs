const INGREDIENTS = {
    agua: { label: 'Água / Leite', density: 1.0 },
    farinha: { label: 'Farinha de trigo', density: 0.53 },
    acucar: { label: 'Açúcar refinado', density: 0.85 },
    manteiga: { label: 'Manteiga', density: 0.91 },
    arroz: { label: 'Arroz cru', density: 0.82 },
    oleo: { label: 'Óleo vegetal', density: 0.92 }
};

const UNITS = [
    { id: 'xicara', label: 'Xícara (240 ml)', ml: 240, weight: false },
    { id: 'sopa', label: 'Colher de sopa (15 ml)', ml: 15, weight: false },
    { id: 'cha', label: 'Colher de chá (5 ml)', ml: 5, weight: false },
    { id: 'ml', label: 'Mililitros (ml)', ml: 1, weight: false },
    { id: 'g', label: 'Gramas (g)', ml: 1, weight: true }
];

const root = document.createElement('div');
root.className = 'pg-app';

const ingWrap = document.createElement('div');
ingWrap.className = 'pg-field';
const ingLabel = document.createElement('label');
ingLabel.className = 'pg-label';
ingLabel.textContent = 'Ingrediente';
const ingSelect = document.createElement('select');
ingSelect.className = 'pg-select';
for (const [key, item] of Object.entries(INGREDIENTS)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = item.label;
    ingSelect.append(opt);
}
ingWrap.append(ingLabel, ingSelect);

const grid = document.createElement('div');
grid.className = 'pg-grid';

const qtyWrap = document.createElement('div');
const qtyLabel = document.createElement('label');
qtyLabel.className = 'pg-label';
qtyLabel.textContent = 'Quantidade';
const qtyInput = document.createElement('input');
qtyInput.type = 'number';
qtyInput.min = '0';
qtyInput.step = '0.25';
qtyInput.value = '1';
qtyInput.className = 'pg-input';
qtyWrap.append(qtyLabel, qtyInput);

const unitWrap = document.createElement('div');
const unitLabel = document.createElement('label');
unitLabel.className = 'pg-label';
unitLabel.textContent = 'Unidade';
const unitSelect = document.createElement('select');
unitSelect.className = 'pg-select';
for (const unit of UNITS) {
    const opt = document.createElement('option');
    opt.value = unit.id;
    opt.textContent = unit.label;
    unitSelect.append(opt);
}
unitWrap.append(unitLabel, unitSelect);
grid.append(qtyWrap, unitWrap);

const list = document.createElement('div');
list.className = 'pg-list';

function formatNum(value) {
    return Number.isFinite(value) ? Number(value.toFixed(2)).toString() : '0';
}

function update() {
    const amount = Math.max(0, Number(qtyInput.value) || 0);
    const ing = INGREDIENTS[ingSelect.value];
    const sourceUnit = UNITS.find(u => u.id === unitSelect.value);
    const mlTotal = sourceUnit.weight ? amount / ing.density : amount * sourceUnit.ml;

    list.replaceChildren(...UNITS.map(u => {
        const val = u.weight ? mlTotal * ing.density : mlTotal / u.ml;
        const row = document.createElement('div');
        row.className = 'pg-row';
        const left = document.createElement('span');
        left.textContent = u.label;
        const right = document.createElement('strong');
        right.textContent = formatNum(val);
        row.append(left, right);
        return row;
    }));
}

ingSelect.addEventListener('change', update);
unitSelect.addEventListener('change', update);
qtyInput.addEventListener('input', update);

root.append(ingWrap, grid, list);
document.body.append(root);
update();
