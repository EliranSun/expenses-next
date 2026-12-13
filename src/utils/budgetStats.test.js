import { amountCoverage, buildSpendingStats, STATS_LOOKBACK_MONTHS } from './budgetStats';
import { addMonths } from './categoryRange';

const row = (month, category, total, count = 20) => ({ month, category, total, count });

// One row per month for a category, oldest first, ending at `last`.
const series = (category, last, totals) => totals.map((total, i) => (
    row(addMonths(last, i - totals.length + 1), category, total)
));

describe('buildSpendingStats', () => {
    it('summarises a category over the recorded months', () => {
        const rows = series('groceries', '2026-11', [100, 900, 200, 300, 500]);
        const { months, byCategory } = buildSpendingStats({ rows, currentMonth: '2026-12' });

        expect(months).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
        expect(byCategory.groceries).toMatchObject({
            average: 400,
            median: 300,
            recentAverage: 1000 / 3,
            recentCount: 3,
            last: { month: '2026-11', value: 500 },
            max: { month: '2026-08', value: 900 },
            min: { month: '2026-07', value: 100 },
            activeMonths: 5,
        });
    });

    it('averages the two middle months for an even-sized median', () => {
        const rows = series('groceries', '2026-11', [100, 200, 400, 1000]);
        expect(buildSpendingStats({ rows, currentMonth: '2026-12' }).byCategory.groceries.median).toBe(300);
    });

    it('leaves out the current month, which is still in progress', () => {
        const rows = [...series('groceries', '2026-11', [100, 100]), row('2026-12', 'groceries', 5)];
        const { months, byCategory } = buildSpendingStats({ rows, currentMonth: '2026-12' });
        expect(months).toEqual(['2026-10', '2026-11']);
        expect(byCategory.groceries.last.month).toBe('2026-11');
    });

    it('skips months with no data or only a few transactions, and reports them', () => {
        const rows = [
            row('2026-05', 'groceries', 800, 80),
            row('2026-06', 'groceries', 30, 2),
            row('2026-07', 'groceries', 1000, 70),
            row('2026-09', 'groceries', 1200, 90),
        ];
        const stats = buildSpendingStats({ rows, currentMonth: '2026-11' });
        expect(stats.months).toEqual(['2026-05', '2026-07', '2026-09']);
        expect(stats.skipped).toEqual(['2026-06', '2026-08', '2026-10']);
        expect(stats.byCategory.groceries.average).toBe(1000);
    });

    it('counts a recorded month without spending in the category as zero', () => {
        const rows = [
            row('2026-09', 'groceries', 500),
            row('2026-10', 'groceries', 500),
            row('2026-11', 'groceries', 500),
            row('2026-10', 'vacation', 3000, 1),
        ];
        expect(buildSpendingStats({ rows, currentMonth: '2026-12' }).byCategory.vacation).toMatchObject({
            average: 1000, median: 0, activeMonths: 1, activeAverage: 3000, last: { month: '2026-11', value: 0 },
        });
    });

    it('uses the 12 latest recorded months but keeps older ones for last-year lookups', () => {
        const rows = series('groceries', '2026-11', [9999, 9999, ...Array(12).fill(100)]);
        const stats = buildSpendingStats({ rows, currentMonth: '2026-12' });
        expect(stats.months).toHaveLength(12);
        expect(stats.byCategory.groceries.max.value).toBe(100);
        expect(stats.recorded['2025-10'].groceries).toBe(9999);
    });

    it('ignores months older than the lookback', () => {
        const old = addMonths('2026-12', -(STATS_LOOKBACK_MONTHS + 1));
        const stats = buildSpendingStats({ rows: [row(old, 'groceries', 1)], currentMonth: '2026-12' });
        expect(stats.months).toEqual([]);
        expect(stats.skipped).toEqual([]);
        expect(stats.byCategory).toEqual({});
    });

    it('is safe with unknown categories named like Object methods', () => {
        const rows = [row('2026-11', 'constructor', 10), row('2026-11', 'groceries', 10)];
        const stats = buildSpendingStats({ rows, currentMonth: '2026-12' });
        expect(stats.recorded['2026-11']).toEqual({ groceries: 10 });
    });
});

describe('amountCoverage', () => {
    const values = [100, 200, 300, 600].map((value, i) => ({ month: `2026-0${i + 1}`, value }));

    it('counts months at or under the amount and averages the overrun in the rest', () => {
        expect(amountCoverage(values, 200)).toEqual({ kept: 2, total: 4, averageMiss: 250 });
    });

    it('has no overrun when every month fits', () => {
        expect(amountCoverage(values, 600)).toEqual({ kept: 4, total: 4, averageMiss: 0 });
    });

    it('counts months that reached the amount when higher is better', () => {
        expect(amountCoverage(values, 300, true)).toEqual({ kept: 2, total: 4, averageMiss: 150 });
    });
});
