'use client';

import { Suspense, useState, useEffect, useMemo, useCallback, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { orderBy } from 'lodash';
import { HomepageFilterSheet } from '@/components/organisms/HomepageFilterSheet';
import { HomepageFilterControls } from '@/components/organisms/HomepageFilterControls';
import { EditExpenseSheet } from '@/components/organisms/EditExpenseSheet';
import { buildSearchParams } from '@/components/molecules/navbar';
import { GlobalSearch } from '@/features/Search/GlobalSearch';
import { categoryHref } from '@/utils/categoryRange';
import { formatCurrency } from './ExpenseRow';
import { ListView } from './ListView';
import { ColumnsView } from './ColumnsView';
import { CalendarView } from './CalendarView';
import { BudgetView } from './BudgetView';
import { TreemapView } from './TreemapView';
import { ViewSwitcher, VIEWS } from './ViewSwitcher';
import { MonthStepper } from './MonthStepper';
import { HiddenExpenses } from './HiddenExpenses';
import keys from '@/app/he.json';

const VALID_SORT_FIELDS = ['amount', 'date'];
const VALID_SORT_DIRS = ['asc', 'desc'];
const VALID_VIEWS = VIEWS.map(({ id }) => id);
const DEFAULT_SORT_FIELD = 'amount';
const DEFAULT_SORT_DIR = 'desc';
const DEFAULT_VIEW = 'list';
const VIEW_STORAGE_KEY = 'homepage-view';

const pickValid = (value, valids, fallback) =>
    valids.includes(value) ? value : fallback;

// Updates URL params without triggering a Next.js navigation / server refetch.
// Sort/dir/view are purely client-side display state; we still mirror them to
// the URL so the values persist across reloads and remain shareable.
const writeUrlParams = (updates) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    Object.entries(updates).forEach(([key, value]) => {
        if (value === null || value === undefined) {
            url.searchParams.delete(key);
        } else {
            url.searchParams.set(key, value);
        }
    });
    window.history.replaceState(null, '', url.toString());
};

const readStoredView = () => {
    try {
        return window.localStorage.getItem(VIEW_STORAGE_KEY);
    } catch {
        return null;
    }
};

const storeView = (mode) => {
    try {
        window.localStorage.setItem(VIEW_STORAGE_KEY, mode);
    } catch {
        // Storage unavailable (private mode, blocked) - URL param still applies.
    }
};

const getCategoricalData = (expenses = []) => {
    const Categories = {};
    let totalAmount = 0;
    let incomeAmount = 0;
    let expenseAmount = 0;

    expenses.forEach(item => {
        if (item.category === "income") {
            totalAmount += item.amount;
            incomeAmount += item.amount;
        } else {
            totalAmount -= item.amount;
            expenseAmount += item.amount;
        }

        Categories[item.category] = [
            ...(Categories[item.category] || []),
            item,
        ];
    })

    return { Categories, totalAmount, incomeAmount, expenseAmount };
}

const summarizeCategory = (categoryItems) => {
    const total = categoryItems.reduce((prev, curr) => prev + curr.amount, 0);
    const timestamps = categoryItems.map((i) => i.timestamp ?? new Date(i.date).getTime());
    const latest = timestamps.length ? Math.max(...timestamps) : 0;
    const earliest = timestamps.length ? Math.min(...timestamps) : 0;
    return { total, latest, earliest };
};

// One page, several views of the same month. Every view reads `visibleItems`,
// so the URL filters (account/year/month/category) and tap-to-hide apply to
// all of them alike. Search is separate: it queries the whole DB in a modal.
function ExpensesExplorerInner({
    items = [],
    updateExpense,
    deleteExpense,
    budgetTargets,
}) {
    const searchParams = useSearchParams();
    const router = useRouter();
    const [editingId, setEditingId] = useState(null);
    // A search hit can be outside the loaded month, so it's edited by value.
    const [editingSearchHit, setEditingSearchHit] = useState(null);
    const [localItems, setLocalItems] = useState(items);
    const [searchVersion, setSearchVersion] = useState(0);
    const [idsToFilter, setIdsToFilter] = useState([]);
    // Navbar clicks (year/month/account/category) trigger router.push and a
    // server refetch. Wrapping that in a transition gives us isPending so we
    // can dim the content immediately and signal that something is happening.
    const [isPending, startUrlTransition] = useTransition();

    // Sort/view live in local state so changes don't trigger a server re-render
    // (and therefore don't re-run fetchExpenses). The URL is synced via
    // window.history.replaceState below so reloads still see the chosen values.
    const [sortField, setSortField] = useState(() =>
        pickValid(searchParams.get('sort'), VALID_SORT_FIELDS, DEFAULT_SORT_FIELD)
    );
    const [sortDir, setSortDir] = useState(() =>
        pickValid(searchParams.get('dir'), VALID_SORT_DIRS, DEFAULT_SORT_DIR)
    );
    const [viewMode, setViewModeState] = useState(() =>
        pickValid(searchParams.get('view'), VALID_VIEWS, DEFAULT_VIEW)
    );

    // localStorage isn't available during SSR, so restore the saved view after
    // mount. An explicit ?view= in the URL wins over the stored preference.
    useEffect(() => {
        if (searchParams.get('view')) return;
        const stored = readStoredView();
        if (VALID_VIEWS.includes(stored)) setViewModeState(stored);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        setLocalItems(items);
    }, [items]);

    const year = searchParams.get('year') || '';
    const month = searchParams.get('month') || '';
    const account = searchParams.get('account') || '';

    const selectedCategories = useMemo(() => {
        const raw = searchParams.get('category');
        return raw ? raw.split(',') : [];
    }, [searchParams]);

    const filteredItems = useMemo(() => localItems.filter((item) =>
        selectedCategories.length === 0 || selectedCategories.includes(item.category)
    ), [localItems, selectedCategories]);

    const visibleItems = useMemo(() => filteredItems.filter((item) =>
        !idsToFilter.includes(item.id)
    ), [filteredItems, idsToFilter]);

    const trendHref = useCallback((category) => categoryHref({
        category,
        year: searchParams.get('year'),
        month: searchParams.get('month'),
        account: searchParams.get('account'),
    }), [searchParams]);

    const sortCriteria = useMemo(() => [sortField, sortDir], [sortField, sortDir]);

    const setSortCriteria = useCallback(([field, direction]) => {
        setSortField(field);
        setSortDir(direction);
        writeUrlParams({
            sort: field === DEFAULT_SORT_FIELD ? null : field,
            dir: direction === DEFAULT_SORT_DIR ? null : direction,
        });
    }, []);

    const setViewMode = useCallback((mode) => {
        setViewModeState(mode);
        storeView(mode);
        writeUrlParams({ view: mode === DEFAULT_VIEW ? null : mode });
    }, []);

    // Server-side filters (year/month/account) go through router.push so the
    // page refetches; buildSearchParams keeps sort/view/category intact.
    const navigate = useCallback((updates) => {
        startUrlTransition(() =>
            router.push(`${window.location.pathname}?${buildSearchParams(updates)}`));
    }, [router]);

    const categoricalData = useMemo(() => getCategoricalData(visibleItems), [visibleItems]);

    // Categories are ranked by the items *before* tap-to-hide, so hiding an
    // expense updates its card's total without reshuffling the cards around it.
    const categoryRank = useMemo(() => {
        const ranked = orderBy(
            Object.entries(getCategoricalData(filteredItems).Categories)
                .map(([key, categoryItems]) => ({ key, ...summarizeCategory(categoryItems) })),
            [(c) => {
                if (sortField === 'amount') return c.total;
                return sortDir === 'asc' ? c.earliest : c.latest;
            }],
            [sortDir]
        );
        return new Map(ranked.map(({ key }, index) => [key, index]));
    }, [filteredItems, sortField, sortDir]);

    const sortedCategories = useMemo(() => orderBy(
        Object.entries(categoricalData.Categories).map(([key, categoryItems]) => {
            const sortedItems = orderBy(categoryItems, [sortField], [sortDir]);
            return { key, categoryItems, sortedItems, ...summarizeCategory(categoryItems) };
        }),
        [(c) => categoryRank.get(c.key)]
    ), [categoricalData.Categories, categoryRank, sortField, sortDir]);

    const editingExpense = useMemo(
        () => editingSearchHit ?? localItems.find((item) => item.id === editingId) ?? null,
        [editingSearchHit, localItems, editingId]
    );

    const refresh = useCallback(() => startUrlTransition(() => router.refresh()), [router]);

    const closeEditor = useCallback(() => {
        setEditingId(null);
        setEditingSearchHit(null);
    }, []);

    const afterMutation = useCallback(() => {
        closeEditor();
        setSearchVersion((v) => v + 1);
        refresh();
    }, [closeEditor, refresh]);

    const handleSaved = useCallback((updated) => {
        setLocalItems((prev) => prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
        afterMutation();
    }, [afterMutation]);

    const handleDeleted = useCallback((id) => {
        setLocalItems((prev) => prev.filter((item) => item.id !== id));
        afterMutation();
    }, [afterMutation]);

    // Jump to the hit's month with account/category cleared so it's visible.
    const goToSearchHit = useCallback((item) => navigate({
        year: String(item.year).padStart(2, '0'),
        month: String(item.month).padStart(2, '0'),
        account: null,
        category: null,
    }), [navigate]);

    const search = (
        <GlobalSearch
            version={searchVersion}
            onPick={goToSearchHit}
            onEdit={setEditingSearchHit}
        />
    );

    const hideItem = useCallback((id) => setIdsToFilter((prev) => [...prev, id]), []);
    const restoreItem = useCallback((id) => setIdsToFilter((prev) => prev.filter((hiddenId) => hiddenId !== id)), []);

    const hiddenItems = useMemo(() => filteredItems.filter((item) =>
        idsToFilter.includes(item.id)
    ), [filteredItems, idsToFilter]);
    const hiddenData = useMemo(() => getCategoricalData(hiddenItems), [hiddenItems]);

    const restoreAll = useCallback(() => {
        const shown = new Set(hiddenItems.map((item) => item.id));
        setIdsToFilter((prev) => prev.filter((id) => !shown.has(id)));
    }, [hiddenItems]);

    const hiddenExpenses = (
        <HiddenExpenses
            items={hiddenItems}
            incomeAmount={hiddenData.incomeAmount}
            expenseAmount={hiddenData.expenseAmount}
            onRestore={restoreItem}
            onRestoreAll={restoreAll}
        />
    );

    const renderView = () => {
        switch (viewMode) {
            case 'columns':
                return <ColumnsView sortedCategories={sortedCategories} trendHref={trendHref} onHide={hideItem} onEdit={setEditingId} />;
            case 'calendar':
                return (
                    <CalendarView
                        items={visibleItems}
                        year={year}
                        month={month}
                        onHide={hideItem}
                        onEdit={setEditingId}
                        onPickMonth={(picked) => navigate({ month: picked })}
                    />
                );
            case 'treemap':
                return <TreemapView items={visibleItems} onHide={hideItem} onEdit={setEditingId} />;
            case 'budget':
                return <BudgetView items={visibleItems} year={year} month={month} account={account} budgetTargets={budgetTargets} />;
            default:
                return <ListView sortedCategories={sortedCategories} trendHref={trendHref} onHide={hideItem} onEdit={setEditingId} />;
        }
    };

    return (
        <div className="w-full max-w-screen-xl mx-auto">
            <div className="md:hidden">
                <HomepageFilterSheet
                    search={search}
                    sortCriteria={sortCriteria}
                    setSortCriteria={setSortCriteria}
                    onUrlChange={startUrlTransition}
                />
            </div>
            <div className="md:flex md:flex-col lg:grid lg:grid-cols-3 lg:gap-6 lg:items-start">
                <aside className="hidden md:block mb-4 lg:mb-0 lg:order-last lg:col-span-1 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
                    <HomepageFilterControls
                        search={search}
                        sortCriteria={sortCriteria}
                        setSortCriteria={setSortCriteria}
                        onUrlChange={startUrlTransition}
                    />
                </aside>
                <div className="min-w-0 lg:col-span-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <ViewSwitcher value={viewMode} onChange={setViewMode} />
                        <MonthStepper year={year} month={month} onNavigate={navigate} />
                    </div>
                    {viewMode !== 'budget' && (
                        <div className="my-6 flex flex-col items-start gap-1">
                            <div className="flex gap-3 text-xs tabular-nums text-gray-500 dark:text-gray-400">
                                <span>{keys.income} {formatCurrency(categoricalData.incomeAmount)}</span>
                                <span>{keys.expenses} {formatCurrency(categoricalData.expenseAmount)}</span>
                            </div>
                            <span className="text-xs font-semibold tracking-widest text-gray-500 dark:text-gray-400">
                                {keys.bottom_line}
                            </span>
                            <span className="text-4xl font-black tabular-nums text-gray-900 dark:text-gray-100 font-[family-name:var(--font-geist-mono)]">
                                {formatCurrency(categoricalData.totalAmount)}
                            </span>
                            {hiddenExpenses}
                        </div>
                    )}
                    {viewMode === 'budget' && (hiddenItems.length > 0
                        ? <div className="my-6 flex">{hiddenExpenses}</div>
                        : <div className="h-6" />)}
                    {isPending && (
                        <div
                            role="status"
                            aria-label={keys.loading}
                            className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2 bg-gray-900/90 text-white rounded-full px-4 py-2 shadow-lg backdrop-blur-sm">
                            <span className="inline-block h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                            <span className="text-sm">{keys.loading}</span>
                        </div>
                    )}
                    <div
                        aria-busy={isPending}
                        className={isPending ? 'opacity-60 pointer-events-none transition-opacity' : 'transition-opacity'}>
                        {renderView()}
                    </div>
                </div>
            </div>
            <EditExpenseSheet
                expense={editingExpense}
                open={!!editingExpense}
                onClose={closeEditor}
                onSaved={handleSaved}
                onDeleted={handleDeleted}
                updateExpense={updateExpense}
                deleteExpense={deleteExpense}
            />
        </div>
    );
}

export default function ExpensesExplorer(props) {
    return (
        <Suspense fallback={<div>{keys.loading}</div>}>
            <ExpensesExplorerInner {...props} />
        </Suspense>
    );
}
