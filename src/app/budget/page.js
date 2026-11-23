import { MainNavBar } from "@/components/molecules/MainNavBar";
import { Accounts } from "@/constants/account";
import { fetchBudgetTargets, fetchCategoryMonthlyTotals } from "@/utils/db";
import { buildBudgetGrid } from "@/utils/budget";
import { monthsBetween, parseRange } from "@/utils/categoryRange";
import keys from "@/app/he.json";
import { AccountTabs, BUDGET_PAGE_ACCOUNTS } from "./AccountTabs";
import { BudgetHistoryGrid } from "./BudgetHistoryGrid";

export default async function BudgetPage({ searchParams }) {
    const sp = await searchParams;
    const account = BUDGET_PAGE_ACCOUNTS.includes(sp.account) ? sp.account : "private";
    const range = parseRange({ from: sp.from, to: sp.to });
    const months = monthsBetween(range.from, range.to);

    // Same guard as /categories: a group with no account numbers has no rows.
    const accountNumbers = Accounts[account];
    const [actualRows, targets] = await Promise.all([
        accountNumbers.length
            ? fetchCategoryMonthlyTotals({ startDate: range.startDate, endDate: range.endDate, accounts: accountNumbers })
            : [],
        fetchBudgetTargets({ account, from: range.from, to: range.to }),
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
                {/* Editor (Task 7) */}
            </div>
        </div>
    );
}
