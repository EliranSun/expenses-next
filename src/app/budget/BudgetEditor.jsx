"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Categories } from "@/constants";
import { resolveTargets } from "@/utils/budget";
import { monthKeyOf } from "@/utils/categoryRange";
import keys from "@/app/he.json";
import { AmountCheck, CategoryStats, ExceptionStats, StatsBasis } from "./CategoryStats";

const amountFormat = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 0 });
const formatAmount = (amount) => (amount == null ? keys.budget_no_target : amountFormat.format(amount));

const parseAmount = (raw) => {
    if (raw === "" || raw == null) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
};

const categoryEntries = Object.entries(Categories);

const inputClass = "border rounded px-2 py-1 bg-transparent";
const buttonClass = "px-3 py-1 rounded-lg text-sm bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900 disabled:opacity-40";
const linkButtonClass = "text-sm text-gray-500 hover:text-red-500 underline";

// Runs a server action; on success refreshes the server-rendered page.
const useRunAction = () => {
    const router = useRouter();
    return async (action, args) => {
        let res;
        try {
            res = await action(args);
        } catch (error) {
            res = { ok: false, error: error?.message };
        }
        if (!res?.ok) {
            toast.error(`${keys.budget_save_failed}: ${res?.error ?? ""}`);
            return false;
        }
        router.refresh();
        return true;
    };
};

const CategoryEditRow = ({ account, category, name, emoji, history, summary, currentMonth, run, actions }) => {
    const [amount, setAmount] = useState("");
    const [from, setFrom] = useState(currentMonth);
    const parsed = parseAmount(amount);

    const current = useMemo(() => {
        let row;
        for (const entry of history) {
            if (entry.effectiveFrom > currentMonth) break;
            row = entry;
        }
        return row;
    }, [history, currentMonth]);

    // What the past is compared against: the typed amount, else the target.
    const considered = parsed ?? current?.amount ?? undefined;
    const isIncome = category === "income";

    const save = async (value) => {
        const ok = await run(actions.setBudget, { account, category, amount: value, effectiveFrom: from });
        if (ok) setAmount("");
    };

    return (
        <div role="group" aria-label={name} className="bg-white dark:bg-black rounded-lg p-3 shadow-sm space-y-2">
            <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                    <span>{emoji}</span>
                    <span>{name}</span>
                </span>
                <span className="text-sm tabular-nums text-gray-600 dark:text-gray-300">
                    {current && current.amount != null ? formatAmount(current.amount) : "—"}
                </span>
            </div>
            {history.length > 0 && (
                <ul className="flex flex-wrap gap-1 text-xs text-gray-500">
                    {history.map((entry) => (
                        <li key={entry.effectiveFrom} className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 rounded-full px-2 py-0.5">
                            <span className="tabular-nums">{formatAmount(entry.amount)}</span>
                            <span>{`מ-${entry.effectiveFrom}`}</span>
                            <button
                                type="button"
                                aria-label={`${keys.budget_remove} ${entry.effectiveFrom}`}
                                onClick={() => run(actions.deleteBudget, { account, category, effectiveFrom: entry.effectiveFrom })}
                                className="hover:text-red-500">
                                ✕
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {summary && <CategoryStats summary={summary} amount={considered} isIncome={isIncome} />}
            <div className="flex flex-wrap items-center gap-2">
                <input
                    type="number"
                    inputMode="numeric"
                    aria-label={keys.budget_amount}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className={`${inputClass} w-24 text-end`} />
                <input
                    type="month"
                    aria-label={keys.budget_from}
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    className={inputClass} />
                <button type="button" disabled={parsed === undefined || !from} onClick={() => save(parsed)} className={buttonClass}>
                    {keys.budget_save}
                </button>
                <button type="button" disabled={!from} onClick={() => save(null)} className={linkButtonClass}>
                    {keys.budget_stop}
                </button>
            </div>
            {summary && <AmountCheck summary={summary} amount={considered} isIncome={isIncome} />}
        </div>
    );
};

const ExceptionRow = ({ account, category, name, emoji, month, regular, existing, stats, run, actions }) => {
    const [amount, setAmount] = useState(existing?.amount != null ? String(existing.amount) : "");
    const parsed = parseAmount(amount);

    return (
        <div role="group" aria-label={name} className="bg-white dark:bg-black rounded-lg p-3 shadow-sm space-y-2">
            <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 flex-1">
                    <span>{emoji}</span>
                    <span>{name}</span>
                </span>
                <input
                    type="number"
                    inputMode="numeric"
                    aria-label={keys.budget_amount}
                    value={amount}
                    placeholder={regular === undefined ? "—" : String(regular)}
                    onChange={(e) => setAmount(e.target.value)}
                    className={`${inputClass} w-24 text-end`} />
                <button
                    type="button"
                    disabled={parsed === undefined}
                    onClick={() => run(actions.setBudgetException, { account, category, amount: parsed, month })}
                    className={buttonClass}>
                    {keys.budget_save}
                </button>
                {existing ? (
                    <button
                        type="button"
                        aria-label={`${keys.budget_remove} ${month}`}
                        onClick={() => run(actions.deleteBudgetException, { account, category, month })}
                        className="text-gray-400 hover:text-red-500">
                        ✕
                    </button>
                ) : (
                    <span className="w-4" />
                )}
            </div>
            {stats && <ExceptionStats stats={stats} category={category} month={month} />}
        </div>
    );
};

// Edits one account group's budgets. entries: { budgets, exceptions } as
// returned by fetchBudgetEntries for that group. actions: the budget server
// actions from db.js, passed in by the server page. stats: past spending from
// buildSpendingStats, shown on each card to help choose an amount.
export function BudgetEditor({ account, entries, actions, stats, currentMonth = monthKeyOf(new Date()) }) {
    const run = useRunAction();
    const [exceptionMonth, setExceptionMonth] = useState(currentMonth);

    const historyByCategory = useMemo(() => {
        const result = {};
        entries.budgets.forEach((entry) => {
            if (!Object.hasOwn(result, entry.category)) result[entry.category] = [];
            result[entry.category].push(entry);
        });
        Object.values(result).forEach((list) => list.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)));
        return result;
    }, [entries.budgets]);

    const regularTargets = useMemo(
        () => resolveTargets({ budgets: entries.budgets, exceptions: [], months: [exceptionMonth] })[exceptionMonth] ?? {},
        [entries.budgets, exceptionMonth],
    );
    const monthExceptions = useMemo(() => Object.fromEntries(
        entries.exceptions.filter((e) => e.month === exceptionMonth).map((e) => [e.category, e]),
    ), [entries.exceptions, exceptionMonth]);

    return (
        <div className="space-y-10">
            <section aria-label={keys.budget_edit_title} className="space-y-3">
                <h2 className="text-xl font-bold">{keys.budget_edit_title}</h2>
                <p className="text-sm text-gray-500">{keys.budget_edit_hint}</p>
                {stats && <StatsBasis stats={stats} />}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                    {/* Keyed by account so an unsaved amount can't be saved to another one. */}
                    {categoryEntries.map(([category, { name, emoji }]) => (
                        <CategoryEditRow
                            key={`${account}-${category}`}
                            account={account}
                            category={category}
                            name={name}
                            emoji={emoji}
                            history={Object.hasOwn(historyByCategory, category) ? historyByCategory[category] : []}
                            summary={stats?.byCategory[category]}
                            currentMonth={currentMonth}
                            run={run}
                            actions={actions} />
                    ))}
                </div>
            </section>
            <section aria-label={keys.budget_exceptions_title} className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-xl font-bold">{keys.budget_exceptions_title}</h2>
                    <input
                        type="month"
                        aria-label={keys.budget_month}
                        value={exceptionMonth}
                        onChange={(e) => setExceptionMonth(e.target.value)}
                        className={inputClass} />
                </div>
                <p className="text-sm text-gray-500">{keys.budget_exceptions_hint}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {categoryEntries.map(([category, { name, emoji }]) => (
                        <ExceptionRow
                            key={`${account}-${exceptionMonth}-${category}`}
                            account={account}
                            category={category}
                            name={name}
                            emoji={emoji}
                            month={exceptionMonth}
                            regular={regularTargets[category]}
                            existing={monthExceptions[category]}
                            stats={stats}
                            run={run}
                            actions={actions} />
                    ))}
                </div>
            </section>
        </div>
    );
}
