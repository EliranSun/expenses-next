'use client';

import { useMemo } from 'react';
import InfoDisplay from '@/components/molecules/info-display';
import { ExpensesTileData } from '@/components/organisms/ExpensesTileData';
import { buildBudgetData } from '@/utils/budget';
import { groupExpensesByMonth } from '@/utils';
import keys from '@/app/he.json';
import { Currency } from './Currency';

const TopExpenses = ({ expenses }) => (
    <div className="border border-gray-200 dark:border-gray-700 rounded-xl p-3 space-y-2">
        <h3 className="font-bold">{keys.top_expenses}</h3>
        <div className="flex flex-col gap-2 text-xs">
            {expenses
                .filter((expense) => expense.category !== 'income')
                .sort((a, b) => b.amount - a.amount)
                .slice(0, 20)
                .map((expense) => (
                    <Currency
                        key={expense.id}
                        col
                        amount={expense.amount}
                        label={expense.name} />
                ))}
        </div>
    </div>
);

const Hint = ({ children }) => (
    <p className="text-center text-gray-500 dark:text-gray-400 py-12">{children}</p>
);

// Budget vs. actual for one month. Accounts are already filtered in SQL by the
// shared account filter, so every row passed in counts (isPrivate=false).
// budgetTargets are the month's targets for the same account filter
// ({ [category]: amount }; categories without a target are absent).
export function BudgetView({ items, year, month, account, budgetTargets = {} }) {
    const hasMonth = Boolean(year && month);

    const data = useMemo(() => {
        if (!hasMonth) return null;
        const byMonth = groupExpensesByMonth(items, false);
        return byMonth[2000 + Number(year)]?.[Number(month) - 1] ?? null;
    }, [items, year, month, hasMonth]);

    const budgetData = useMemo(() => buildBudgetData(budgetTargets), [budgetTargets]);
    const hasIncomeTarget = 'income' in budgetTargets;
    const hasExpenseTarget = Object.keys(budgetTargets).some((category) => category !== 'income');

    if (!hasMonth) return <Hint>{keys.pick_month}</Hint>;
    if (!data) return <Hint>{keys.no_data}</Hint>;

    return (
        <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono">
                <InfoDisplay
                    amount={data.totalIncome}
                    outOf={hasIncomeTarget ? budgetData.totalIncome : undefined}
                    label={keys.income}
                    isVisible
                    iconName="coins" />
                <InfoDisplay
                    amount={data.totalExpenses}
                    outOf={hasExpenseTarget ? budgetData.totalExpenses : undefined}
                    label={keys.expenses}
                    isVisible
                    iconName="shoppingCart" />
                <InfoDisplay
                    amount={data.total}
                    label={keys.bottom_line}
                    isVisible
                    outOf={hasIncomeTarget || hasExpenseTarget ? budgetData.total : undefined}
                    isPositive={data.total > 0}
                    isNegative={data.total < 0}
                    iconName={data.total > 0 ? 'trendUp' : 'trendDown'} />
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
                <div className="xl:col-span-2">
                    <ExpensesTileData data={data} budgetData={budgetData} year={year} month={month} account={account || undefined} />
                </div>
                <div className="xl:sticky xl:top-4 xl:self-start">
                    <TopExpenses expenses={data.expenses} />
                </div>
            </div>
        </div>
    );
}
