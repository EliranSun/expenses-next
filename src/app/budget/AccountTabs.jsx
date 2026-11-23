import Link from "next/link";
import classNames from "classnames";
import keys from "@/app/he.json";

export const BUDGET_PAGE_ACCOUNTS = ["private", "shared", "wife", "all"];

// Account switcher for /budget; keeps the selected month range.
export function AccountTabs({ account, from, to }) {
    return (
        <div role="group" aria-label={keys.account} className="inline-flex gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-xl">
            {BUDGET_PAGE_ACCOUNTS.map((name) => {
                const params = new URLSearchParams({ account: name, from, to });
                const isActive = name === account;
                return (
                    <Link
                        key={name}
                        href={`/budget?${params.toString()}`}
                        aria-current={isActive ? "page" : undefined}
                        className={classNames("px-3 py-1 rounded-lg text-sm", {
                            "bg-white dark:bg-black shadow-sm font-bold": isActive,
                            "text-gray-500 hover:text-gray-900 dark:hover:text-gray-100": !isActive,
                        })}>
                        {keys.accounts[name]}
                    </Link>
                );
            })}
        </div>
    );
}
