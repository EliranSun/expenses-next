// Spending figures that help choose a budget amount per category. Pure
// functions over the rows of fetchCategoryMonthlyTotals.

import { Categories } from '@/constants';
import { isBudgetCategory } from '@/utils/budget';
import { addMonths, monthsBetween } from '@/utils/categoryRange';

// How far back to fetch. Deeper than the months summarised, so gaps in the
// data still leave enough months and "same month last year" is available.
export const STATS_LOOKBACK_MONTHS = 24;
const SUMMARY_MONTHS = 12;
const RECENT_MONTHS = 3;

// Statements are imported by hand, so some months are empty or hold just a
// few rows. Counting those as low-spending months would drag every figure
// down. A month is 'recorded' when it has at least this share of a typical
// month's transactions.
const RECORDED_SHARE = 0.25;

const averageOf = (numbers) => (
    numbers.length ? numbers.reduce((sum, n) => sum + n, 0) / numbers.length : 0
);

const medianOf = (numbers) => {
    if (!numbers.length) return 0;
    const sorted = [...numbers].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const summarizeCategory = (values) => {
    const numbers = values.map(({ value }) => value);
    const recent = numbers.slice(-RECENT_MONTHS);
    const active = numbers.filter((n) => n !== 0);
    return {
        values,
        average: averageOf(numbers),
        median: medianOf(numbers),
        recentAverage: averageOf(recent),
        recentCount: recent.length,
        last: values[values.length - 1],
        max: values.reduce((best, v) => (v.value > best.value ? v : best)),
        min: values.reduce((best, v) => (v.value < best.value ? v : best)),
        activeMonths: active.length,
        activeAverage: averageOf(active),
    };
};

// months: the recorded months summarised, oldest first. skipped: months since
// the first of them left out for missing data. recorded: totals per recorded
// month in the whole lookback. byCategory: a summary per category, empty when
// no month is recorded. The current month is never included: it isn't over.
export const buildSpendingStats = ({ rows = [], currentMonth }) => {
    const lookback = monthsBetween(addMonths(currentMonth, -STATS_LOOKBACK_MONTHS), addMonths(currentMonth, -1));
    const counts = new Map();
    const totals = new Map(lookback.map((month) => [month, {}]));
    rows.forEach(({ month, category, total, count }) => {
        const monthTotals = totals.get(month);
        if (!monthTotals) return;
        counts.set(month, (counts.get(month) ?? 0) + count);
        if (isBudgetCategory(category)) monthTotals[category] = (monthTotals[category] ?? 0) + total;
    });

    const minCount = medianOf([...counts.values()]) * RECORDED_SHARE;
    const recordedMonths = lookback.filter((month) => counts.has(month) && counts.get(month) >= minCount);
    const months = recordedMonths.slice(-SUMMARY_MONTHS);
    const skipped = months.length
        ? lookback.filter((month) => month > months[0] && !months.includes(month))
        : [];

    const byCategory = months.length
        ? Object.fromEntries(Object.keys(Categories).map((category) => [
            category,
            summarizeCategory(months.map((month) => ({ month, value: totals.get(month)[category] ?? 0 }))),
        ]))
        : {};

    return {
        months,
        skipped,
        recorded: Object.fromEntries(recordedMonths.map((month) => [month, totals.get(month)])),
        byCategory,
    };
};

// Whether a month kept to the amount: spending at or under it, or income
// (higherIsBetter) that reached it.
export const keepsAmount = (value, amount, higherIsBetter = false) => (
    higherIsBetter ? value >= amount : value <= amount
);

// How an amount would have done in past months: how many kept to it, and by
// how much the others missed on average.
export const amountCoverage = (values, amount, higherIsBetter = false) => {
    const missed = values.filter(({ value }) => !keepsAmount(value, amount, higherIsBetter));
    return {
        kept: values.length - missed.length,
        total: values.length,
        averageMiss: averageOf(missed.map(({ value }) => Math.abs(value - amount))),
    };
};
