import { buildBudgetData, buildBudgetGrid, isMonthKey, mapLegacyOverrides, resolveTargets, sumGroups, toMonthStart } from './budget';

const groceries = [
    { category: 'groceries', amount: 1000, effectiveFrom: '2025-01' },
    { category: 'groceries', amount: 800, effectiveFrom: '2026-03' },
];

describe('resolveTargets', () => {
    it('later effective_from only affects later months', () => {
        expect(resolveTargets({ budgets: groceries, exceptions: [], months: ['2026-02', '2026-03', '2026-04'] }))
            .toEqual({
                '2026-02': { groceries: 1000 },
                '2026-03': { groceries: 800 },
                '2026-04': { groceries: 800 },
            });
    });

    it('exception wins for its month only', () => {
        const exceptions = [{ category: 'groceries', month: '2026-03', amount: 2000 }];
        expect(resolveTargets({ budgets: groceries, exceptions, months: ['2026-03', '2026-04'] }))
            .toEqual({ '2026-03': { groceries: 2000 }, '2026-04': { groceries: 800 } });
    });

    it('NULL amount means no target from that month', () => {
        const budgets = [
            { category: 'groceries', amount: 1000, effectiveFrom: '2025-01' },
            { category: 'groceries', amount: null, effectiveFrom: '2026-03' },
        ];
        const result = resolveTargets({ budgets, exceptions: [], months: ['2026-02', '2026-03', '2026-04'] });
        expect(result['2026-02']).toEqual({ groceries: 1000 });
        expect(result['2026-03']).not.toHaveProperty('groceries');
        expect(result['2026-04']).not.toHaveProperty('groceries');
    });

    it('NULL exception removes the target for one month only', () => {
        const exceptions = [{ category: 'groceries', month: '2026-03', amount: null }];
        const result = resolveTargets({ budgets: groceries, exceptions, months: ['2026-03', '2026-04'] });
        expect(result['2026-03']).not.toHaveProperty('groceries');
        expect(result['2026-04']).toEqual({ groceries: 800 });
    });

    it('months before first effective_from have no targets', () => {
        expect(resolveTargets({ budgets: groceries, exceptions: [], months: ['2024-12'] }))
            .toEqual({ '2024-12': {} });
    });

    it('leaves never-budgeted categories absent', () => {
        const result = resolveTargets({ budgets: groceries, exceptions: [], months: ['2026-04'] });
        expect(Object.keys(result['2026-04'])).toEqual(['groceries']);
    });

    it('zero is a real target', () => {
        const budgets = [{ category: 'vacation', amount: 0, effectiveFrom: '2025-01' }];
        expect(resolveTargets({ budgets, exceptions: [], months: ['2025-05'] }))
            .toEqual({ '2025-05': { vacation: 0 } });
    });
});

describe('sumGroups', () => {
    it('adds groups per month and category', () => {
        expect(sumGroups([{ m: { groceries: 1000 } }, { m: { groceries: 500, car: 250 } }]))
            .toEqual({ m: { groceries: 1500, car: 250 } });
    });

    it('keeps a zero from one group', () => {
        expect(sumGroups([{ m: { vacation: 0 } }, { m: {} }])).toEqual({ m: { vacation: 0 } });
    });
});

describe('buildBudgetData', () => {
    it('sums income and expenses', () => {
        expect(buildBudgetData({ income: 15000, savings: 6000, groceries: 1000 })).toEqual({
            totalIncome: 15000,
            totalExpenses: 7000,
            total: 8000,
            categoryTotals: { income: 15000, savings: 6000, groceries: 1000 },
        });
    });
});

describe('month keys', () => {
    it('toMonthStart adds the first day', () => {
        expect(toMonthStart('2026-03')).toBe('2026-03-01');
    });

    it('isMonthKey accepts only YYYY-MM with a real month', () => {
        expect(isMonthKey('2026-03')).toBe(true);
        expect(isMonthKey('2026-13')).toBe(false);
        expect(isMonthKey('2026-3')).toBe(false);
        expect(isMonthKey(undefined)).toBe(false);
    });
});

describe('buildBudgetGrid', () => {
    const months = ['2026-01', '2026-02'];
    const actualRows = [
        { month: '2026-01', category: 'income', total: 14000 },
        { month: '2026-01', category: 'groceries', total: 1200 },
        { month: '2026-01', category: 'restaurants', total: 300 },
        { month: '2026-02', category: 'groceries', total: 900 },
        { month: '2026-02', category: 'income', total: 16000 },
    ];
    const targets = {
        '2026-01': { income: 15000, groceries: 1000 },
        '2026-02': { income: 15000, groceries: 1000 },
    };
    const grid = buildBudgetGrid({ months, actualRows, targets });
    const row = (category) => grid.rows.find((r) => r.category === category);

    it('puts income first, then expenses by total spent', () => {
        expect(grid.rows.map((r) => r.category)).toEqual(['income', 'groceries', 'restaurants']);
    });

    it('marks expense over target as missed', () => {
        expect(row('groceries').cells.map((c) => c.status)).toEqual(['missed', 'within']);
    });

    it('marks income below target as missed', () => {
        expect(row('income').cells.map((c) => c.status)).toEqual(['missed', 'within']);
    });

    it('cell has status none without target', () => {
        expect(row('restaurants').cells[0]).toEqual({ month: '2026-01', actual: 300, target: undefined, status: 'none' });
    });

    it('fills months without spending with zero', () => {
        expect(row('restaurants').cells[1]).toMatchObject({ actual: 0 });
    });

    it('totals only sum budgeted categories', () => {
        expect(grid.totals.expenses.cells[0]).toEqual({ month: '2026-01', actual: 1500, target: 1000, status: 'missed' });
        expect(grid.totals.net.cells[0]).toEqual({ month: '2026-01', actual: 12500, target: 14000, status: 'missed' });
    });

    it('includes a budgeted category with no spending', () => {
        const withCar = buildBudgetGrid({ months, actualRows, targets: { '2026-01': { car: 250 } } });
        expect(withCar.rows.map((r) => r.category)).toContain('car');
    });

    it('totals have no target when nothing is budgeted', () => {
        const empty = buildBudgetGrid({ months, actualRows, targets: {} });
        expect(empty.totals.expenses.cells[0].status).toBe('none');
        expect(empty.totals.net.cells[0].target).toBeUndefined();
    });
});

describe('mapLegacyOverrides', () => {
    it('maps default and month entries', () => {
        expect(mapLegacyOverrides({
            default: { groceries: 900, vacation: 0 },
            '2025-12': { gifts: 300 },
        })).toEqual({
            budgets: [
                { account: 'private', category: 'groceries', amount: 900, effectiveFrom: '2025-07' },
                { account: 'private', category: 'vacation', amount: 0, effectiveFrom: '2025-07' },
            ],
            exceptions: [{ account: 'private', category: 'gifts', amount: 300, month: '2025-12' }],
        });
    });

    it('drops non-numeric values and unknown keys', () => {
        expect(mapLegacyOverrides({
            default: { groceries: 'abc', nope: 5 },
            junk: { gifts: 1 },
            '2025-12': { gifts: null },
        })).toEqual({ budgets: [], exceptions: [] });
    });

    it('handles a missing or broken payload', () => {
        expect(mapLegacyOverrides(null)).toEqual({ budgets: [], exceptions: [] });
    });
});

describe('prototype-named categories', () => {
    it('resolveTargets does not throw on a stored row named like an Object method', () => {
        const budgets = [{ category: 'constructor', amount: 5, effectiveFrom: '2025-01' }, ...groceries];
        expect(() => resolveTargets({ budgets, exceptions: [], months: ['2026-04'] })).not.toThrow();
        expect(resolveTargets({ budgets, exceptions: [], months: ['2026-04'] })['2026-04'].groceries).toBe(800);
    });

    it('mapLegacyOverrides drops Object method names', () => {
        expect(mapLegacyOverrides({ default: { constructor: 5, toString: 1 } })).toEqual({ budgets: [], exceptions: [] });
    });
});
