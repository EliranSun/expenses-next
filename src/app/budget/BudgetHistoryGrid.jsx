import Link from "next/link";
import classNames from "classnames";
import { Categories } from "@/constants";
import { formatMonthLabel, monthTransactionsHref } from "@/utils/categoryRange";
import keys from "@/app/he.json";

const compact = new Intl.NumberFormat("he-IL", { notation: "compact", maximumFractionDigits: 1 });
const fmt = (value) => compact.format(Math.round(value));

const STATUS_CLASS = {
    within: "text-green-700 dark:text-green-400",
    missed: "text-red-700 dark:text-red-400",
    none: "text-gray-600 dark:text-gray-300",
};

const CellContent = ({ cell }) => (
    <span className={classNames("tabular-nums whitespace-nowrap", STATUS_CLASS[cell.status])}>
        <span>{fmt(cell.actual)}</span>
        <span className="text-gray-400"> / </span>
        <span>{cell.target === undefined ? "—" : fmt(cell.target)}</span>
    </span>
);

// Rows = categories (income first), columns = months. Each cell shows
// actual / target, coloured by whether the target was kept, and links to that
// month's transactions. The category name links to its trend over the same range.
export function BudgetHistoryGrid({ grid, months, account }) {
    const linkAccount = account && account !== "all" ? account : undefined;
    const trendHref = (category) => {
        const params = new URLSearchParams({ category, from: months[0], to: months[months.length - 1] });
        if (linkAccount) params.set("account", linkAccount);
        return `/categories?${params.toString()}`;
    };

    const totalRows = [
        { key: "income", label: keys.income, cells: grid.totals.income.cells },
        { key: "expenses", label: keys.expenses, cells: grid.totals.expenses.cells },
        { key: "net", label: keys.bottom_line, cells: grid.totals.net.cells },
    ];

    return (
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
            <table className="w-full text-sm font-mono">
                <thead className="bg-gray-50 dark:bg-gray-900">
                    <tr>
                        <th className="sticky right-0 bg-gray-50 dark:bg-gray-900 p-2 text-start">{keys.budget_category}</th>
                        {months.map((month) => (
                            <th key={month} className="p-2 text-center font-normal text-gray-500 whitespace-nowrap">
                                {formatMonthLabel(month)}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {grid.rows.map(({ category, cells }) => {
                        const meta = Categories[category];
                        const label = meta ? `${meta.emoji} ${meta.name}` : category;
                        return (
                            <tr key={category} className="border-t border-gray-100 dark:border-gray-800">
                                <th scope="row" className="sticky right-0 bg-white dark:bg-black p-2 text-start font-normal whitespace-nowrap">
                                    <Link href={trendHref(category)} className="hover:text-blue-500">{label}</Link>
                                </th>
                                {cells.map((cell) => (
                                    <td key={cell.month} className="p-2 text-center">
                                        <Link
                                            href={monthTransactionsHref({ month: cell.month, categories: [category], account: linkAccount })}
                                            className="hover:underline">
                                            <CellContent cell={cell} />
                                        </Link>
                                    </td>
                                ))}
                            </tr>
                        );
                    })}
                </tbody>
                <tfoot>
                    {totalRows.map(({ key, label, cells }) => (
                        <tr key={key} className="border-t-2 border-gray-200 dark:border-gray-700 font-bold">
                            <th scope="row" className="sticky right-0 bg-white dark:bg-black p-2 text-start whitespace-nowrap">{label}</th>
                            {cells.map((cell) => (
                                <td key={cell.month} className="p-2 text-center"><CellContent cell={cell} /></td>
                            ))}
                        </tr>
                    ))}
                </tfoot>
            </table>
        </div>
    );
}
