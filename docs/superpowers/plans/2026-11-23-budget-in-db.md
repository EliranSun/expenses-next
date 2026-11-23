# Budget in the DB Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move budgets from localStorage into Postgres, per account group, with values that apply from a chosen month onward, and show budget against actual on Home, in a month-by-month grid on `/budget`, and as a target line on the `/categories` chart.

**Architecture:** Two tables (`budgets` with `effective_from`, `budget_exceptions` per month). `db.js` fetches the raw rows; pure functions in `src/utils/budget.js` resolve them into per-month targets, sum groups for `all`, and build the grid. Server components fetch targets and pass them down as props; edits go through server actions in `db.js` followed by `router.refresh()`.

**Tech Stack:** Next.js 15 app router, React 19, `@neondatabase/serverless` raw SQL, Tailwind, recharts, Jest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-23-budget-in-db-design.md`

## Global Constraints

- Account groups stored: exactly `'private' | 'shared' | 'wife'`. `'all'` is never stored; it is the sum of the three.
- Month keys in JS are `'YYYY-MM'`; in SQL, `DATE` set to the 1st of the month.
- `amount = 0` is a real target ("spend nothing"); `amount = NULL` / missing means **no target**, rendered as `—` with no progress bar.
- Target precedence for a (group, month, category): exception for that month → latest `budgets` row with `effective_from <= month` → no target. A winning row with NULL amount → no target.
- `all` target = sum of the groups that have a target; absent if none do.
- Income/expense/bottom-line target totals sum only categories that have a target. `income` is income; every other category (savings included) is an expense.
- Home with no `account` param compares against `all`.
- Real budget numbers must not be committed. `db/seeds/` is git-ignored; seeds are run by hand.
- Server actions return `{ ok: true }` or `{ ok: false, error }` (existing `db.js` pattern); `'use server'` inside each function.
- Hebrew UI strings go in `src/app/he.json`.
- Work on a branch, never on `main`: `claude/budget-in-db`.

## Review Focus

1. **A category spent in but never budgeted** must show actual with `—` and must not count toward target totals (not be treated as 0). → Task 2 test `resolveTargets leaves never-budgeted categories absent`, Task 6 test `grid cell has status none without target`.
2. **A month before the first budget row** (e.g. 2024-12) has no targets at all, not the earliest values carried backwards. → Task 2 test `months before first effective_from have no targets`.
3. **`all` when only one group has a 0 target** must be 0 (over on any spend), not absent. → Task 2 test `sumGroups keeps a zero from one group`.
4. **Editing with a mid-range start month** (set groceries to 800 from 2026-03 while viewing 2025-12…2026-11) changes only months from 2026-03 on. → Task 2 test `later effective_from only affects later months`.
5. **Bad input to a server action** (`account: 'all'`, unknown category, `'2026-13'`, non-numeric amount) is rejected with `{ ok: false }` and never reaches SQL. → Task 3 test `setBudget rejects invalid input without querying`.

---

### Task 1: Branch, schema migration, local seed

**Files:**
- Create: `db/migrations/0005_budgets.sql`
- Create (NOT committed): `db/seeds/budgets_seed.sql`
- Modify: `.gitignore`
- Commit with it: `docs/superpowers/specs/2026-11-23-budget-in-db-design.md`, this plan

- [ ] **Step 1: Branch.** `git checkout -b claude/budget-in-db`
- [ ] **Step 2: Write `0005_budgets.sql`.** Exactly the two `CREATE TABLE IF NOT EXISTS` statements from the spec's "Data model" section (nullable `amount`, `CHECK` on account and day-1 dates, `UNIQUE` keys), inside `BEGIN; … COMMIT;`. Header comment with deploy order: (1) run this file, (2) run `db/seeds/budgets_seed.sql` by hand, (3) deploy code, (4) owner clicks "import from this browser" on `/budget`.
- [ ] **Step 3: Add `db/seeds/` to `.gitignore`.**
- [ ] **Step 4: Write `db/seeds/budgets_seed.sql` locally** from `src/constants/budget.js`: one `INSERT … ON CONFLICT (account, category, effective_from) DO UPDATE SET amount = EXCLUDED.amount` per (category, month) for the `Budget` constant's months `2025-01, 2025-02, 2025-03, 2025-05, 2025-06` (`account='private'`), plus every `DefaultCategoryTotals` entry at `2025-07-01`.
- [ ] **Step 5: Verify the seed stays untracked.** Run: `git status --porcelain db/` — Expected: the migration appears; nothing under `db/seeds/` appears.
- [ ] **Step 6: Commit** migration, `.gitignore`, spec, plan: `git commit -m "Add budgets tables migration; ignore local seeds"`

---

### Task 2: Pure budget logic

**Files:**
- Create: `src/utils/budget.js`
- Test: `src/utils/budget.test.js`

**Interfaces:**
- Produces:
  - `BUDGET_ACCOUNTS = ['private', 'shared', 'wife']`
  - `resolveTargets({ budgets, exceptions, months }) -> { [month]: { [category]: number } }` — `budgets: [{ category, amount: number|null, effectiveFrom: 'YYYY-MM' }]`, `exceptions: [{ category, month: 'YYYY-MM', amount: number|null }]`, `months: 'YYYY-MM'[]`. A category with no target in a month is **absent** from that month's object.
  - `sumGroups(perGroup: Array<ReturnType<resolveTargets>>) -> same shape`
  - `buildBudgetData(targets: { [category]: number }) -> { totalIncome, totalExpenses, total, categoryTotals }` (moved from `src/constants/budget.js`, same output; absent categories simply don't contribute).
  - `toMonthStart('YYYY-MM') -> 'YYYY-MM-01'`; `isMonthKey(s) -> boolean` (`/^\d{4}-(0[1-9]|1[0-2])$/`).

- [ ] **Step 1: Write failing tests** in `src/utils/budget.test.js`:
  - `later effective_from only affects later months`: budgets groceries 1000 @2025-01, 800 @2026-03; months `['2026-02','2026-03','2026-04']` → `{ '2026-02': { groceries: 1000 }, '2026-03': { groceries: 800 }, '2026-04': { groceries: 800 } }`.
  - `exception wins for its month only`: same budgets plus exception groceries 2000 @2026-03 → `2026-03` groceries 2000, `2026-04` groceries 800.
  - `NULL amount means no target from that month`: groceries 1000 @2025-01, null @2026-03 → `2026-02` has groceries, `2026-03` and `2026-04` don't (`not.toHaveProperty('groceries')`).
  - `NULL exception removes the target for one month only`.
  - `months before first effective_from have no targets`: groceries 1000 @2025-01, months `['2024-12']` → `{ '2024-12': {} }`.
  - `resolveTargets leaves never-budgeted categories absent`.
  - `zero is a real target`: amount 0 → `toEqual({ vacation: 0 })`.
  - `sumGroups adds groups per month and category`: `{m:{groceries:1000}}` + `{m:{groceries:500, car:250}}` → `{m:{groceries:1500, car:250}}`.
  - `sumGroups keeps a zero from one group`: `{m:{vacation:0}}` + `{m:{}}` → `{m:{vacation:0}}`.
  - `buildBudgetData sums income and expenses`: `{ income: 15000, savings: 6000, groceries: 1000 }` → `{ totalIncome: 15000, totalExpenses: 7000, total: 8000 }`.
- [ ] **Step 2: Run** `npx jest src/utils/budget.test.js` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the functions above in `src/utils/budget.js`. Month keys compare as strings (`'2025-07' <= '2026-03'`).
- [ ] **Step 4: Run** `npx jest src/utils/budget.test.js` — Expected: PASS.
- [ ] **Step 5: Commit** `"Add pure budget target resolution"`

---

### Task 3: DB reads and server actions

**Files:**
- Modify: `src/utils/db.js` (append a "Budgets" section)
- Test: `src/utils/db.test.js`

**Interfaces:**
- Consumes: Task 2 `resolveTargets`, `sumGroups`, `BUDGET_ACCOUNTS`, `toMonthStart`, `isMonthKey`; `Categories` from `@/constants`.
- Produces:
  - `fetchBudgetEntries({ accounts: string[] }) -> { [account]: { budgets: [{ category, amount, effectiveFrom }], exceptions: [{ category, month, amount }] } }` — two queries (`budgets`, `budget_exceptions`) filtered by `account = ANY($1)`, dates returned as `'YYYY-MM'` via `TO_CHAR(…, 'YYYY-MM')`, `amount` as `float` or `null`. Ordered by category, date.
  - `fetchBudgetTargets({ account, from, to }) -> { [month]: { [category]: number } }` — `account` is `'private'|'shared'|'wife'|'all'|undefined` (undefined → `'all'`); `from`/`to` inclusive `'YYYY-MM'`. Uses `fetchBudgetEntries` + `monthsBetween` (from `@/utils/categoryRange`) + `resolveTargets`, and `sumGroups` for `all`.
  - Server actions, each `'use server'`, each returning `{ ok }`/`{ ok:false, error }`:
    - `setBudget({ account, category, amount, effectiveFrom })` — upsert; `amount` may be `null` ("no target from this month").
    - `deleteBudget({ account, category, effectiveFrom })`
    - `setBudgetException({ account, category, month, amount })` — upsert; `amount` may be `null`.
    - `deleteBudgetException({ account, category, month })`
    - `importLegacyBudgets({ budgets, exceptions })` — arrays already in the `setBudget` / `setBudgetException` argument shapes; validates every entry first, then writes all in one `sql.transaction`.
  - Validation for all writes: `account ∈ BUDGET_ACCOUNTS`, `category ∈ Categories`, month keys pass `isMonthKey`, `amount` is `null` or a finite number.

- [ ] **Step 1: Write failing tests** in `db.test.js` (same `sqlMock` setup):
  - `fetchBudgetTargets resolves private targets` — mock the two queries' rows; assert result for `{ account: 'private', from: '2026-02', to: '2026-03' }`.
  - `fetchBudgetTargets sums groups for all and for no account` — rows for private and shared; `account: undefined` and `'all'` give the same summed result; first query's params include `['private','shared','wife']`.
  - `setBudget upserts with the first of the month` — assert SQL contains `ON CONFLICT (account, category, effective_from)` and params `['private', 'groceries', 800, '2026-03-01']`.
  - `setBudget stores null as no target` — params contain `null`.
  - `setBudget rejects invalid input without querying` — each of `account:'all'`, `category:'nope'`, `effectiveFrom:'2026-13'`, `amount:'abc'` → `{ ok: false }`, `sqlMock` not called.
  - `importLegacyBudgets writes everything in one transaction` and `rejects the whole import if one entry is invalid` (no transaction call).
- [ ] **Step 2: Run** `npx jest src/utils/db.test.js` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** in `db.js`.
- [ ] **Step 4: Run** `npx jest src/utils/db.test.js` — Expected: PASS.
- [ ] **Step 5: Commit** `"Read and write budgets in the DB"`

---

### Task 4: InfoDisplay handles zero and missing targets

**Files:**
- Modify: `src/components/molecules/info-display.jsx`
- Test: `src/components/molecules/info-display.test.jsx` (create)

**Interfaces:**
- Produces: `InfoDisplay` keeps its props. New behaviour: `outOf == null` → no target amount, no progress bar, `—` instead of a percentage. `outOf === 0` and `|amount| > 0` → bar full and red (over), text `100%`. `outOf === 0` and `amount === 0` → empty green bar, `0%`.

- [ ] **Step 1: Write failing tests** — `shows dash and no bar without a target` (query the bar by a `data-testid="progress"`), `zero target with spending is over` (bar has class `bg-red-500`), `zero target without spending is within`.
- [ ] **Step 2: Run** `npx jest src/components/molecules/info-display.test.jsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** Add `data-testid="progress"` to the bar's inner div.
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `"InfoDisplay: zero is a target, missing target shows a dash"`

---

### Task 5: Home Budget tab reads DB targets

**Files:**
- Modify: `src/app/page.js`, `src/features/ExpensesExplorer/index.jsx` (prop pass-through), `src/features/ExpensesExplorer/BudgetView.jsx`, `src/components/organisms/ExpensesTileData.jsx`, `src/app/he.json` (remove `budget_private_note`)
- Test: `src/features/ExpensesExplorer/index.test.jsx`

**Interfaces:**
- Consumes: Task 3 `fetchBudgetTargets`, Task 2 `buildBudgetData`, Task 4 `InfoDisplay`.
- Produces: `ExpensesExplorer` and `BudgetView` accept `budgetTargets: { [category]: number }` (one month, may be `{}`).

- [ ] **Step 1: Replace the two budget-view tests** with: `budget view compares against the passed targets` (render with `budgetTargets={{ groceries: 100 }}`, expect the groceries tile to show `100`), `category without a target shows a dash`, and `no private-only note for any account` (`account=shared`, note text absent).
- [ ] **Step 2: Run** `npx jest src/features/ExpensesExplorer/index.test.jsx` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** `page.js`: when `year && month`, `fetchBudgetTargets({ account, from: key, to: key })` with `key = \`20${year}-${String(month).padStart(2, '0')}\``, pass `budgetTargets={targets[key] ?? {}}`. `BudgetView`: drop `useBudgetOverrides`/`getBudgetForMonth`, use `buildBudgetData(budgetTargets)`; summary cards get `outOf` only when at least one target of that kind exists, else `undefined`. `ExpensesTileData`: pass `budgetData.categoryTotals[category]` through unchanged (absent → `undefined` → dash). Remove the note and its he.json key.
- [ ] **Step 4: Run** `npx jest src/features/ExpensesExplorer` — Expected: PASS.
- [ ] **Step 5: Commit** `"Home budget tab: per-account targets from the DB"`

---

### Task 6: `/budget` history grid

**Files:**
- Modify: `src/app/budget/page.js` (becomes a server component)
- Create: `src/app/budget/BudgetHistoryGrid.jsx`, `src/app/budget/AccountTabs.jsx`
- Modify: `src/utils/budget.js` (+ `buildBudgetGrid`), `src/app/he.json`
- Test: `src/utils/budget.test.js`, `src/app/budget/BudgetHistoryGrid.test.jsx`

**Interfaces:**
- Consumes: `fetchCategoryMonthlyTotals` (rows `{ month, category, total }`, spending positive), `fetchBudgetTargets`, `parseRange`, `monthsBetween`, `Accounts`, `categoryHref`, `monthTransactionsHref`.
- Produces:
  - `buildBudgetGrid({ months, actualRows, targets }) -> { rows: [{ category, cells: [{ month, actual, target?, status }] }], totals: { income, expenses, net }: each { cells: [...] } }` where `status ∈ 'within' | 'missed' | 'none'`. Expense: `within` if `actual <= target`. Income and net: `within` if `actual >= target`. No target → `'none'`. Rows: income first, then expense categories with any actual or target in range, sorted by total actual descending.
  - `page.js` reads `?account=` (default `'private'`; one of `private|shared|wife|all`) and `?from=&to=` via `parseRange` (default last 12 months).

- [ ] **Step 1: Write failing tests** — in `budget.test.js`: `grid marks expense over target as missed`, `grid marks income below target as missed`, `grid cell has status none without target`, `grid totals only sum budgeted categories`. In `BudgetHistoryGrid.test.jsx`: renders `—` for a no-target cell; a category row links to `categoryHref`.
- [ ] **Step 2: Run** `npx jest src/utils/budget.test.js src/app/budget` — Expected: FAIL.
- [ ] **Step 3: Implement** `buildBudgetGrid`, `AccountTabs` (links preserving `from`/`to`), `BudgetHistoryGrid` (table, horizontal scroll on narrow screens, cell shows `actual / target`, colour by status using the green/red classes `InfoDisplay` uses, cell links to `monthTransactionsHref({ month, categories: [category], account })`), and the server `page.js` rendering tabs + grid. Leave a placeholder where the editor goes (Task 7).
- [ ] **Step 4: Run** the tests — Expected: PASS.
- [ ] **Step 5: Commit** `"Budget page: month-by-month budget vs. actual grid"`

---

### Task 7: `/budget` editor and legacy import

**Files:**
- Create: `src/app/budget/BudgetEditor.jsx`, `src/app/budget/LegacyBudgetImport.jsx`
- Modify: `src/app/budget/page.js`, `src/utils/budget.js` (+ `mapLegacyOverrides`), `src/app/he.json`
- Test: `src/utils/budget.test.js`, `src/app/budget/BudgetEditor.test.jsx`

**Interfaces:**
- Consumes: `fetchBudgetEntries`, `setBudget`, `deleteBudget`, `setBudgetException`, `deleteBudgetException`, `importLegacyBudgets` (Task 3).
- Produces:
  - `mapLegacyOverrides(overrides) -> { budgets, exceptions }`: `overrides.default[cat]` → `{ account: 'private', category: cat, amount, effectiveFrom: '2025-07' }`; each `overrides['YYYY-MM'][cat]` → `{ account: 'private', category: cat, month: 'YYYY-MM', amount }`. Ignores unknown keys and non-numeric amounts.
  - `BudgetEditor({ account, entries })` — `entries` is one group's `{ budgets, exceptions }`. Hidden when `account === 'all'`.

- [ ] **Step 1: Write failing tests** — `mapLegacyOverrides maps default and month entries`, `mapLegacyOverrides drops non-numeric values`; in `BudgetEditor.test.jsx` (mock `@/utils/db` and `next/navigation`): `shows value history per category` (renders `1000` and `800` with their months), `saving calls setBudget with amount and start month` (default start = current month), `stop budgeting calls setBudget with null amount`, `exception section calls setBudgetException for the chosen month`.
- [ ] **Step 2: Run** `npx jest src/utils/budget.test.js src/app/budget` — Expected: FAIL.
- [ ] **Step 3: Implement.** Editor: for each category, the value in effect this month and the month it started, earlier values as `"1000 מ-2025-01 → 800 מ-2026-03"`, an amount input plus `type="month"` start input, a "stop budgeting" action, delete on a history entry; a second section for one-month exceptions for a chosen month. After each action: `toast` on error (sonner, as elsewhere), `router.refresh()` on success. `LegacyBudgetImport`: client-only, renders a button only if `localStorage.getItem('budgetOverrides')` is set; on click → `importLegacyBudgets(mapLegacyOverrides(parsed))`, on `ok` remove the key and refresh.
- [ ] **Step 4: Run** the tests — Expected: PASS.
- [ ] **Step 5: Commit** `"Budget page: editor with effective-from history, legacy import"`

---

### Task 8: Target line on the `/categories` chart

**Files:**
- Modify: `src/app/categories/page.js`, `src/app/categories/CategoryAnalytics.jsx`, `src/utils/categoryRange.js` (+ `addTargets`)
- Test: `src/utils/categoryRange.test.js`

**Interfaces:**
- Consumes: `fetchBudgetTargets`.
- Produces: `addTargets(data, targets, keys) -> data` — for each point and each key with a target that month, sets `point[\`${key}__target\`] = amount`; leaves it unset otherwise (so recharts breaks the line). `CategoryAnalytics` takes a new `targets` prop.

- [ ] **Step 1: Write failing tests** — `addTargets sets target fields per month`, `addTargets leaves months without a target unset`, `addTargets ignores OTHER_KEY`.
- [ ] **Step 2: Run** `npx jest src/utils/categoryRange.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** `page.js` fetches `fetchBudgetTargets({ account, from: range.from, to: range.to })`. Line chart only: for each series key with any target, a second `<Line dataKey={\`${key}__target\`} strokeDasharray="4 4" dot={false} stroke={colorOf(key)} legendType="none" connectNulls={false} />`; tooltip label `"<name> · יעד"`.
- [ ] **Step 4: Run** `npx jest src/utils/categoryRange.test.js` — Expected: PASS.
- [ ] **Step 5: Commit** `"Category trend chart: dashed budget target line"`

---

### Task 9: Remove the old budget code and update docs

**Files:**
- Delete: `src/constants/budget.js`, `src/hooks/useBudgetOverrides.js`
- Modify: `src/components/organisms/table.jsx` (remove `Budget` import, `temporalBudget`, `budget` memos), `ARCHITECTURE.md`, `REFACTOR.md`

- [ ] **Step 1: Confirm the seed was written** (Task 1 Step 4) — deleting the constant is the last place the 2025 numbers live outside git history.
- [ ] **Step 2: Delete and edit.** Then run `git grep -n "constants/budget\|useBudgetOverrides\|budgetOverrides\b"` — Expected: only `LegacyBudgetImport.jsx` (the localStorage key string).
- [ ] **Step 3: Update docs.** `ARCHITECTURE.md`: budget is DB-backed (`budgets`, `budget_exceptions`, `src/utils/budget.js`), `/budget` = grid + editor, chart target line. `REFACTOR.md`: tick the Phase 3 budget item and the Phase 4 "lift budget calculation out of table.jsx" item.
- [ ] **Step 4: Full verification.** Run `npm run test:ci` — Expected: all suites pass. Run `npm run build` — Expected: build succeeds.
- [ ] **Step 5: Preview check** against a DB where `0005` and the seed have run: Home budget tab for `private`, `shared`, no account; `/budget` grid for each account + editor round-trip (set a value from a mid-range month, see only later months change); `/categories` line chart shows the dashed target.
- [ ] **Step 6: Commit** `"Remove hardcoded budget and localStorage budget code"`

---

## Deployment (owner)

1. Run `db/migrations/0005_budgets.sql` on Neon.
2. Run `db/seeds/budgets_seed.sql` on Neon (local file, not in git).
3. Deploy the branch.
4. Open `/budget` in the browser that holds the old budgets and click "import from this browser".
