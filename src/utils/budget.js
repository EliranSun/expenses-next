// Budget targets: resolving stored rows into per-month targets, summing
// account groups for "all", and income/expense totals. Pure functions; the
// DB access lives in db.js.

import { Categories } from '@/constants';

export const BUDGET_ACCOUNTS = ['private', 'shared', 'wife'];

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const isMonthKey = (value) => typeof value === 'string' && MONTH_KEY_RE.test(value);

export const isBudgetCategory = (category) => typeof category === 'string' && Object.hasOwn(Categories, category);

export const toMonthStart = (monthKey) => `${monthKey}-01`;

// Target per month and category for one account group. Precedence: the
// month's exception, else the latest budget whose effectiveFrom <= month,
// else no target. A winning row with a null amount also means no target.
// Categories without a target are absent from the month's object.
export const resolveTargets = ({ budgets = [], exceptions = [], months = [] }) => {
    // Maps, not plain objects: a stored category named like an Object
    // method ('constructor') must not collide with prototype properties.
    const byCategory = new Map();
    budgets.forEach((row) => {
        if (!byCategory.has(row.category)) byCategory.set(row.category, []);
        byCategory.get(row.category).push(row);
    });
    byCategory.forEach((rows) => rows.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)));

    const exceptionsByMonth = new Map();
    exceptions.forEach(({ category, month, amount }) => {
        if (!exceptionsByMonth.has(month)) exceptionsByMonth.set(month, new Map());
        exceptionsByMonth.get(month).set(category, amount);
    });

    const result = {};
    months.forEach((month) => {
        const targets = {};
        byCategory.forEach((rows, category) => {
            let current;
            for (const row of rows) {
                if (row.effectiveFrom > month) break;
                current = row;
            }
            if (current && current.amount != null) targets[category] = current.amount;
        });
        (exceptionsByMonth.get(month) ?? new Map()).forEach((amount, category) => {
            if (amount == null) delete targets[category];
            else targets[category] = amount;
        });
        result[month] = targets;
    });
    return result;
};

// Sum several groups' resolved targets. A category has a summed target when
// at least one group has one (a 0 counts).
export const sumGroups = (perGroup = []) => {
    const result = {};
    perGroup.forEach((group) => {
        Object.entries(group).forEach(([month, targets]) => {
            const out = (result[month] ??= {});
            Object.entries(targets).forEach(([category, amount]) => {
                out[category] = (out[category] ?? 0) + amount;
            });
        });
    });
    return result;
};

// Income vs. expense totals for one month's targets. Categories without a
// target are simply absent and don't contribute.
export const buildBudgetData = (categoryTotals = {}) => {
    let totalIncome = 0;
    let totalExpenses = 0;
    Object.entries(categoryTotals).forEach(([category, amount]) => {
        const value = Number(amount) || 0;
        if (category === 'income') totalIncome += value;
        else totalExpenses += value;
    });
    return {
        totalIncome,
        totalExpenses,
        total: totalIncome - totalExpenses,
        categoryTotals,
    };
};

// The old localStorage budgets ({ default: {cat: n}, 'YYYY-MM': {cat: n} }),
// all private, as setBudget / setBudgetException arguments. Defaults apply
// from 2025-07, the month after the old hardcoded history ends.
export const LEGACY_DEFAULT_FROM = '2025-07';

export const mapLegacyOverrides = (overrides) => {
    const budgets = [];
    const exceptions = [];
    if (!overrides || typeof overrides !== 'object') return { budgets, exceptions };
    const valid = (category, amount) => isBudgetCategory(category) && typeof amount === 'number' && Number.isFinite(amount);
    Object.entries(overrides.default ?? {}).forEach(([category, amount]) => {
        if (valid(category, amount)) {
            budgets.push({ account: 'private', category, amount, effectiveFrom: LEGACY_DEFAULT_FROM });
        }
    });
    Object.entries(overrides).forEach(([month, values]) => {
        if (!isMonthKey(month) || !values || typeof values !== 'object') return;
        Object.entries(values).forEach(([category, amount]) => {
            if (valid(category, amount)) exceptions.push({ account: 'private', category, amount, month });
        });
    });
    return { budgets, exceptions };
};

// Month-by-month budget vs. actual for the /budget grid.
// actualRows: [{ month, category, total }] from fetchCategoryMonthlyTotals
// (spending positive, income as absolute values). targets: resolved targets
// per month. A cell is 'within' when an expense stays at or under its target
// or income / net reach theirs, 'missed' otherwise, 'none' without a target.
const cellStatus = (actual, target, higherIsBetter) => {
    if (target === undefined) return 'none';
    const within = higherIsBetter ? actual >= target : actual <= target;
    return within ? 'within' : 'missed';
};

const makeCell = (month, actual, target, higherIsBetter) => ({
    month,
    actual,
    target,
    status: cellStatus(actual, target, higherIsBetter),
});

const sumValues = (entries) => entries.reduce((sum, [, value]) => sum + value, 0);

export const buildBudgetGrid = ({ months = [], actualRows = [], targets = {} }) => {
    const actual = {};
    const spentByCategory = {};
    const monthSet = new Set(months);
    actualRows.forEach(({ month, category, total }) => {
        if (!monthSet.has(month)) return;
        const monthActual = (actual[month] ??= {});
        monthActual[category] = (monthActual[category] ?? 0) + total;
        spentByCategory[category] = (spentByCategory[category] ?? 0) + total;
    });

    const categories = new Set(Object.keys(spentByCategory));
    months.forEach((month) => Object.keys(targets[month] ?? {}).forEach((c) => categories.add(c)));
    const expenseCategories = [...categories]
        .filter((c) => c !== 'income')
        .sort((a, b) => (spentByCategory[b] ?? 0) - (spentByCategory[a] ?? 0));
    const ordered = categories.has('income') ? ['income', ...expenseCategories] : expenseCategories;

    const rows = ordered.map((category) => ({
        category,
        cells: months.map((month) => makeCell(
            month,
            actual[month]?.[category] ?? 0,
            targets[month]?.[category],
            category === 'income',
        )),
    }));

    const totals = { income: { cells: [] }, expenses: { cells: [] }, net: { cells: [] } };
    months.forEach((month) => {
        const monthActual = actual[month] ?? {};
        const monthTargets = targets[month] ?? {};
        const incomeActual = monthActual.income ?? 0;
        const expensesActual = sumValues(Object.entries(monthActual).filter(([c]) => c !== 'income'));
        const expenseTargets = Object.entries(monthTargets).filter(([c]) => c !== 'income');
        const incomeTarget = monthTargets.income;
        const expensesTarget = expenseTargets.length ? sumValues(expenseTargets) : undefined;
        const netTarget = incomeTarget === undefined && expensesTarget === undefined
            ? undefined
            : (incomeTarget ?? 0) - (expensesTarget ?? 0);
        totals.income.cells.push(makeCell(month, incomeActual, incomeTarget, true));
        totals.expenses.cells.push(makeCell(month, expensesActual, expensesTarget, false));
        totals.net.cells.push(makeCell(month, incomeActual - expensesActual, netTarget, true));
    });

    return { rows, totals };
};
