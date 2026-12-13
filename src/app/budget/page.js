import { MainNavBar } from "@/components/molecules/MainNavBar";
import { Accounts } from "@/constants/account";
import {
    deleteBudget,
    deleteBudgetException,
    fetchBudgetEntries,
    fetchBudgetTargets,
    fetchCategoryMonthlyTotals,
    importLegacyBudgets,
    setBudget,
    setBudgetException,
} from "@/utils/db";
import { buildBudgetGrid, toMonthStart } from "@/utils/budget";
import { buildSpendingStats, STATS_LOOKBACK_MONTHS } from "@/utils/budgetStats";
import { addMonths, monthKeyOf, monthsBetween, parseRange } from "@/utils/categoryRange";
import keys from "@/app/he.json";
import { AccountTabs, BUDGET_PAGE_ACCOUNTS } from "./AccountTabs";
import { BudgetEditor } from "./BudgetEditor";
import { BudgetHistoryGrid } from "./BudgetHistoryGrid";
import { LegacyBudgetImport } from "./LegacyBudgetImport";

const actions = { setBudget, deleteBudget, setBudgetException, deleteBudgetException };

export default async function BudgetPage({ searchParams }) {
    const sp = await searchParams;
    const account = BUDGET_PAGE_ACCOUNTS.includes(sp.account) ? sp.account : "private";
    const range = parseRange({ from: sp.from, to: sp.to });
    const months = monthsBetween(range.from, range.to);
    const currentMonth = monthKeyOf(new Date());

    // Same guard as /categories: a group with no account numbers has no rows.
    const accountNumbers = Accounts[account];
    const isAll = account === "all";
    const [actualRows, targets, entries, statsRows] = await Promise.all([
        accountNumbers.length
            ? fetchCategoryMonthlyTotals({ startDate: range.startDate, endDate: range.endDate, accounts: accountNumbers })
            : [],
        fetchBudgetTargets({ account, from: range.from, to: range.to }),
        isAll ? null : fetchBudgetEntries({ accounts: [account] }),
        // The editor's figures always cover the latest months, whatever range
        // the grid shows.
        !isAll && accountNumbers.length
            ? fetchCategoryMonthlyTotals({
                startDate: toMonthStart(addMonths(currentMonth, -STATS_LOOKBACK_MONTHS)),
                endDate: toMonthStart(currentMonth),
                accounts: accountNumbers,
            })
            : [],
    ]);
    const grid = buildBudgetGrid({ months, actualRows, targets });

    return (
        <div className="p-4 max-w-screen-2xl mx-auto">
            <MainNavBar />
            <div className="space-y-8 my-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-2xl font-bold">{keys.budget}</h1>
                    <AccountTabs account={account} from={range.from} to={range.to} />
                </div>
                <section className="space-y-3">
                    <h2 className="text-xl font-bold">{keys.budget_vs_actual}</h2>
                    <BudgetHistoryGrid grid={grid} months={months} account={account} />
                </section>
                <LegacyBudgetImport importLegacyBudgets={importLegacyBudgets} />
                {isAll ? (
                    <p className="text-sm text-gray-500">{keys.budget_all_readonly}</p>
                ) : (
                    <BudgetEditor
                        account={account}
                        entries={entries[account]}
                        actions={actions}
                        stats={buildSpendingStats({ rows: statsRows, currentMonth })} />
                )}
            </div>
        </div>
    );
}
