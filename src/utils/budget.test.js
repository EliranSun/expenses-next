import { buildBudgetData, isMonthKey, resolveTargets, sumGroups, toMonthStart } from './budget';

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
