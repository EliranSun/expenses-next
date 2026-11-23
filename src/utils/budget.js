// Budget targets: resolving stored rows into per-month targets, summing
// account groups for "all", and income/expense totals. Pure functions; the
// DB access lives in db.js.

export const BUDGET_ACCOUNTS = ['private', 'shared', 'wife'];

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const isMonthKey = (value) => typeof value === 'string' && MONTH_KEY_RE.test(value);

export const toMonthStart = (monthKey) => `${monthKey}-01`;

// Target per month and category for one account group. Precedence: the
// month's exception, else the latest budget whose effectiveFrom <= month,
// else no target. A winning row with a null amount also means no target.
// Categories without a target are absent from the month's object.
export const resolveTargets = ({ budgets = [], exceptions = [], months = [] }) => {
    const byCategory = {};
    budgets.forEach((row) => {
        (byCategory[row.category] ??= []).push(row);
    });
    Object.values(byCategory).forEach((rows) => rows.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)));

    const exceptionsByMonth = {};
    exceptions.forEach(({ category, month, amount }) => {
        (exceptionsByMonth[month] ??= {})[category] = amount;
    });

    const result = {};
    months.forEach((month) => {
        const targets = {};
        Object.entries(byCategory).forEach(([category, rows]) => {
            let current;
            for (const row of rows) {
                if (row.effectiveFrom > month) break;
                current = row;
            }
            if (current && current.amount != null) targets[category] = current.amount;
        });
        Object.entries(exceptionsByMonth[month] ?? {}).forEach(([category, amount]) => {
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
