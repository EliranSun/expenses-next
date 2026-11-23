import { MainNavBar } from "@/components/molecules/MainNavBar";
import { Accounts } from "@/constants/account";
import { fetchBudgetTargets, fetchCategoryMonthlyTotals } from "@/utils/db";
import { parseRange } from "@/utils/categoryRange";
import { CategoryAnalytics } from "./CategoryAnalytics";

export default async function CategoriesPage({ searchParams }) {
    const { category, from, to, account, chart } = await searchParams;
    const range = parseRange({ from, to });
    const selected = category ? category.split(",").filter(Boolean) : [];

    // Same guard as fetchExpenses: an account with no numbers has no rows.
    const accounts = account ? Accounts[account] : undefined;
    const [rows, targets] = await Promise.all([
        account && !accounts?.length
            ? []
            : fetchCategoryMonthlyTotals({ startDate: range.startDate, endDate: range.endDate, accounts }),
        fetchBudgetTargets({ account, from: range.from, to: range.to }),
    ]);

    return (
        <div className="p-4 max-w-screen-2xl mx-auto">
            <MainNavBar />
            <CategoryAnalytics
                rows={rows}
                targets={targets}
                selected={selected}
                from={range.from}
                to={range.to}
                account={account ?? ""}
                chart={chart ?? ""} />
        </div>
    );
}
