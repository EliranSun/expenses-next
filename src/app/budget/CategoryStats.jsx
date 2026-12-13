"use client";

import { useState } from "react";
import classNames from "classnames";
import { amountCoverage, keepsAmount } from "@/utils/budgetStats";
import { addMonths, formatMonthLabel } from "@/utils/categoryRange";
import keys from "@/app/he.json";

const amountFormat = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 0 });
const fmt = (value) => amountFormat.format(Math.round(value));

const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, name) => values[name]);

// One bar per month with a dashed line at the amount being considered. Bars
// that miss the amount are red. Hovering or tapping a month shows its value.
const MonthBars = ({ values, amount, higherIsBetter }) => {
    const [active, setActive] = useState(null);
    const top = Math.max(...values.map(({ value }) => value), amount ?? 0, 1);
    const percent = (value) => `${Math.max(0, (value / top) * 100)}%`;
    const first = values[0];
    const last = values[values.length - 1];

    return (
        <div onPointerLeave={() => setActive(null)}>
            <div
                role="img"
                aria-label={values.map(({ month, value }) => `${formatMonthLabel(month)}: ${fmt(value)}`).join(", ")}
                className="relative flex items-end h-12 border-b border-gray-200 dark:border-gray-700">
                {values.map((entry) => (
                    <div
                        key={entry.month}
                        onPointerEnter={() => setActive(entry)}
                        className="flex-1 h-full flex items-end justify-center px-px">
                        <div
                            style={{ height: percent(entry.value) }}
                            className={classNames("w-full max-w-5 rounded-t", {
                                "min-h-0.5": entry.value > 0,
                                "bg-red-500": amount != null && !keepsAmount(entry.value, amount, higherIsBetter),
                                "bg-gray-400 dark:bg-gray-500": amount == null || keepsAmount(entry.value, amount, higherIsBetter),
                                "opacity-50": active && active.month !== entry.month,
                            })} />
                    </div>
                ))}
                {amount != null && (
                    <div
                        style={{ bottom: percent(amount) }}
                        className="absolute inset-x-0 border-t border-dashed border-gray-900 dark:border-gray-100 pointer-events-none" />
                )}
            </div>
            <div aria-hidden="true" className="flex justify-between text-xs text-gray-500 mt-1">
                {active ? (
                    <span className="mx-auto tabular-nums">{`${formatMonthLabel(active.month)}: ${fmt(active.value)}`}</span>
                ) : (
                    <>
                        <span>{formatMonthLabel(first.month)}</span>
                        {first !== last && <span>{formatMonthLabel(last.month)}</span>}
                    </>
                )}
            </div>
        </div>
    );
};

// A category used in half the months or fewer has a median of (about) zero,
// which says nothing; what it costs when it happens does.
const isOccasional = ({ activeMonths, values }) => activeMonths <= values.length / 2;

const typicalFigure = (summary, isIncome) => {
    if (!isOccasional(summary)) return { label: keys.budget_stats_typical, value: summary.median };
    return {
        label: isIncome ? keys.budget_stats_active_income : keys.budget_stats_active_spending,
        value: summary.activeAverage,
    };
};

const noActivityText = ({ values }, isIncome) => (
    fill(isIncome ? keys.budget_stats_no_income : keys.budget_stats_no_spending, { total: values.length })
);

const Figure = ({ label, value }) => (
    <div>
        <dt className="text-xs text-gray-500">{label}</dt>
        <dd className="text-sm font-bold tabular-nums">{fmt(value)}</dd>
    </div>
);

// Past spending in one category. amount: the amount being typed, else the
// current target; undefined when there is neither.
export const CategoryStats = ({ summary, amount, isIncome }) => {
    const total = summary.values.length;
    if (summary.activeMonths === 0) {
        return <p className="text-xs text-gray-500">{noActivityText(summary, isIncome)}</p>;
    }
    return (
        <div className="space-y-2">
            <MonthBars values={summary.values} amount={amount} higherIsBetter={isIncome} />
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Figure {...typicalFigure(summary, isIncome)} />
                <Figure label={keys.budget_stats_average} value={summary.average} />
                <Figure label={fill(keys.budget_stats_recent, { count: summary.recentCount })} value={summary.recentAverage} />
                <Figure
                    label={fill(keys.budget_stats_last, { month: formatMonthLabel(summary.last.month) })}
                    value={summary.last.value} />
            </dl>
            <p className="text-xs text-gray-500">
                {isOccasional(summary) && `${fill(isIncome ? keys.budget_stats_frequency_income : keys.budget_stats_frequency, { active: summary.activeMonths, total })} · `}
                {fill(keys.budget_stats_range, {
                    min: fmt(summary.min.value),
                    max: fmt(summary.max.value),
                    month: formatMonthLabel(summary.max.month),
                })}
            </p>
        </div>
    );
};

// How the amount would have done in the past months.
export const AmountCheck = ({ summary, amount, isIncome }) => {
    if (amount == null || summary.activeMonths === 0) return null;
    const { kept, total, averageMiss } = amountCoverage(summary.values, amount, isIncome);
    return (
        <p className="text-xs text-gray-700 dark:text-gray-300">
            {fill(isIncome ? keys.budget_check_income : keys.budget_check, { amount: fmt(amount), kept, total })}
            {kept < total && ` · ${fill(isIncome ? keys.budget_check_income_miss : keys.budget_check_miss, { miss: fmt(averageMiss) })}`}
        </p>
    );
};

// One line for a single-month amount: the same month a year earlier (when it
// has data), a typical month and the peak.
export const ExceptionStats = ({ stats, category, month }) => {
    const summary = stats.byCategory[category];
    if (!summary) return null;
    const lastYearMonth = month ? addMonths(month, -12) : undefined;
    const lastYear = stats.recorded[lastYearMonth];
    const isIncome = category === "income";
    const typical = typicalFigure(summary, isIncome);
    const parts = [
        lastYear && `${formatMonthLabel(lastYearMonth)}: ${fmt(lastYear[category] ?? 0)}`,
        ...(summary.activeMonths === 0 ? [noActivityText(summary, isIncome)] : [
            `${typical.label}: ${fmt(typical.value)}`,
            `${keys.budget_stats_peak}: ${fmt(summary.max.value)}`,
        ]),
    ].filter(Boolean);
    return <p className="text-xs text-gray-500 tabular-nums">{parts.join(" · ")}</p>;
};

// Which months the figures come from, and which were left out.
export const StatsBasis = ({ stats }) => {
    const { months, skipped } = stats;
    if (!months.length) return <p className="text-sm text-gray-500">{keys.budget_stats_unavailable}</p>;
    return (
        <p className="text-sm text-gray-500">
            {fill(keys.budget_stats_basis, {
                total: months.length,
                from: formatMonthLabel(months[0]),
                to: formatMonthLabel(months[months.length - 1]),
            })}
            {skipped.length > 0 && ` ${fill(keys.budget_stats_skipped, { months: skipped.map(formatMonthLabel).join(", ") })}`}
        </p>
    );
};
