# Budget in the DB, per account, with budget-vs-actual history

Date: 2026-11-23
Status: awaiting owner approval

## Intent

The app exists to give as many views as possible on the owner's money, to
understand how it is used and how to use it better. Budget is one of those
lenses. Today it is half-built: targets live only in one browser's
localStorage, apply to private accounts only, and can only be compared
against one month at a time. A dead hardcoded budget constant is still in
the tree.

This work makes the budget a real, durable lens:

1. **"Am I on track this month?"** — budget vs. actual for the selected
   month on the Home screen.
2. **"How does it go over time?"** — which categories keep running over,
   which targets are unrealistic, how real spending compares to the plan
   month after month.

## Goals

- Budgets stored in Postgres, not localStorage. Survive browser clears and
  work on every device.
- A separate budget per account group: `private`, `shared`, `wife`. The
  `all` filter shows the sum of the three.
- A budget value applies **from a chosen month onward**. Changing it never
  rewrites the target past months had. One-month exceptions are still
  possible.
- Home screen Budget tab compares against the selected account's budget
  (the "targets are for private accounts" warning goes away).
- A month-by-month budget-vs-actual grid on `/budget`.
- A dashed target line on the `/categories` trend chart.
- Dead code removed: the `Budget` constant in `src/constants/budget.js`
  and the unused `temporalBudget`/`budget` memo in
  `src/components/organisms/table.jsx`.

## Non-goals

- Multi-user / per-user budgets. The app has no auth and one owner.
- Rollover of unspent money between months, alerts, notifications.
- Fixing transfer double-counting between accounts. If money moves from a
  private account to a shared one, actuals under `all` already count it
  on both sides; the `all` budget is a plain sum and inherits the same
  behaviour. Known limitation, out of scope.
- Moving `Categories` or the account-number mapping into the DB (separate
  REFACTOR.md items).

## Anti-goals

- Past months' targets changing because a budget was edited today. That
  would make the history view lie, which defeats the point.
- Losing the budget values currently sitting in the owner's localStorage.

## Constraints

- Next.js 15 app router, server components fetch via `src/utils/db.js`
  (Neon serverless, raw SQL). Mutations are server actions in `db.js`
  (`'use server'` inside each function), following the existing pattern.
- Schema changes are hand-written SQL files in `db/migrations/`, run
  manually against Neon, with deploy-order notes in the file header (see
  `0004_expense_source_fingerprint.sql`). Next file: `0005_budgets.sql`.
- Account groups and their account numbers come from
  `src/constants/account.js` (`Accounts.private|shared|wife|all`). The
  `wife` group currently has no account numbers, so its actuals are empty
  until numbers are added; its budget can still be set.
- Categories come from `Categories` in `src/constants/index.js` (includes
  `income`, `savings`, `baby`, `hobbies`, …). Budget math keeps today's
  rule: `income` is income, every other category (savings included) is an
  expense; bottom line = income − expenses.
- Multi-month actuals already exist: `fetchCategoryMonthlyTotals({
  startDate, endDate, accounts })` returns per-month, per-category totals.
  Reuse it for the grid and the chart.
- UI language is Hebrew, strings in `src/app/he.json`, RTL layout.

## Approaches considered

- **A. Effective-from budgets + one-month exceptions (chosen).** Each
  budget value is stored with the month it starts applying. A month's
  target for a category is the latest value with `effective_from <=` that
  month, unless a one-month exception exists. Matches the existing
  "default" / "this month only" UI, and edits never touch the past.
  Resolving a target is one slightly more involved query.
- **B. A full snapshot per month.** Each month stores its complete budget,
  copied forward when first needed. Reads are trivial, but "change it from
  now on" must update every later already-created month, and months only
  exist once something triggers the copy — easy to get gaps or stale
  copies. Rejected.
- **C. Move today's default + per-month override model into the DB
  as-is.** Cheapest, but editing a default still rewrites past months, so
  the history view would mislead. Rejected.

The owner picked **A**.

## Design

### Data model (`db/migrations/0005_budgets.sql`)

```sql
-- A budget value per account group and category, applying from
-- effective_from (always the 1st of a month) until a later row replaces it.
CREATE TABLE IF NOT EXISTS budgets (
    id SERIAL PRIMARY KEY,
    account TEXT NOT NULL CHECK (account IN ('private', 'shared', 'wife')),
    category TEXT NOT NULL,
    amount NUMERIC,          -- NULL = "no target" from this month on
    effective_from DATE NOT NULL CHECK (EXTRACT(DAY FROM effective_from) = 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (account, category, effective_from)
);

-- A value for one month only; wins over budgets for that month.
CREATE TABLE IF NOT EXISTS budget_exceptions (
    id SERIAL PRIMARY KEY,
    account TEXT NOT NULL CHECK (account IN ('private', 'shared', 'wife')),
    category TEXT NOT NULL,
    month DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
    amount NUMERIC,          -- NULL = "no target" for this month only
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (account, category, month)
);
```

`all` is never stored; it is computed as the sum of the three groups.

### Resolving targets

For an account group and a month range, the target per (month, category)
is:

1. the `budget_exceptions` row for that exact month, if any; else
2. the `budgets` row with the greatest `effective_from <= month`, if any;
   else
3. **no target**.

A resolved row whose `amount` is NULL also means **no target**.

**0 and "no target" are different (owner's decision):**
- `0` is a real target: "spend nothing here". Any spending shows as over
  (red in the grid, over state on Home). Note: `InfoDisplay` today treats
  `outOf === 0` as "no bar"; it must show the over state instead.
- "No target" shows as "—", with actual only and no progress bar.
- "Stop budgeting a category from month X" is its own action in the
  editor: it writes a `budgets` row with `amount = NULL` from X.
  *(Builder's call: also allow deleting a mistaken effective-from row.)*

For `all`, resolve each group separately and sum the groups that have a
target per (month, category). If no group has a target, `all` has no
target; if any group has one (including 0), `all` has the sum.

Implementation lives in `src/utils/db.js` as
`fetchBudgetTargets({ account, startMonth, endMonth })` returning
`[{ month: 'YYYY-MM', category, amount }]`, plus pure helpers in
`src/utils/budget.js` (resolve, sum for `all`, `buildBudgetData` moved
here from `src/constants/budget.js`). Whether resolution happens in SQL
or in JS over the raw rows is left to the builder; the data is small.

### Writes (server actions in `db.js`)

- `setBudget({ account, category, amount, effectiveFrom })` — upsert on
  `(account, category, effective_from)`.
- `deleteBudget({ account, category, effectiveFrom })`.
- `setBudgetException({ account, category, month, amount })` — upsert.
- `deleteBudgetException({ account, category, month })`.

Validate `account` against the three groups and `category` against
`Categories`; normalise dates to the 1st of the month.

### `/budget` page

Rebuilt as a server-rendered page with an account selector
(`private | shared | wife | all`, `?account=` in the URL, default
`private`) and two parts:

1. **History grid (top).** Rows = categories (income first, then
   expenses), columns = months over a selectable range (default: last 12
   months up to the current month, reusing `parseRange` /
   `?from=&to=` like `/categories`). Each cell shows actual and target,
   coloured by status: under target, over target, no target. A totals row
   for income, expenses and bottom line. Each row links to that
   category's `/categories` trend; each cell links to the month's
   transactions (`monthTransactionsHref`). Rough shape:

   ```
                 יולי        אוג׳        ספט׳   …
   💰 הכנסה    15.2k/15k   14.8k/15k   …
   🛒 מצרכים   1.1k/1k ▲   0.9k/1k     …
   🍴 מסעדות   620/500 ▲   480/500     …
   ─────────
   הוצאות      …
   שורה תחתונה …
   ```

   Under `all` the grid is read-only and shows summed targets.

2. **Editor (below), for a single account group.** For each category:
   the current value and the month it applies from, and a short history
   of earlier values ("1000 from 2025-01 → 800 from 2026-11"). Editing
   asks for the amount and the starting month (default: current month).
   A second section manages one-month exceptions for a chosen month,
   like today's "this month only" section. Hidden under `all`.

### Home screen Budget tab

`BudgetView` (`src/features/ExpensesExplorer/BudgetView.jsx`) keeps its
layout but gets its targets from the DB for the current `account` filter
and month instead of `useBudgetOverrides`. Targets are fetched server-side
in `src/app/page.js` alongside `fetchExpenses` and passed down through
`ExpensesExplorer`. The private-only warning (`budget_private_note`) is
removed. Categories with no target show actual only (no progress bar).

### `/categories` trend chart

`fetchBudgetTargets` for the same account and range is passed to
`CategoryAnalytics`. On the **line** chart, for each selected category
that has targets, draw a dashed line in the same series colour. Not drawn
on bar/stacked charts, nor for the "other" series.

### One-time migration of existing data

- **Hardcoded history.** The `Budget` constant holds real private targets
  for 2025-01, -02, -03, -05, -06. Seed these into `budgets` as
  `account='private'` rows with `effective_from` = that month (only where
  the value changed from the previous month is enough, but inserting all
  is also fine because of the upsert). **The real numbers must not be
  committed (owner's decision).** `0005_budgets.sql` holds schema only.
  The seed goes in `db/seeds/budgets_seed.sql`, with `db/seeds/` added to
  `.gitignore`; the owner runs it by hand once. Order: write the seed
  locally from the constant → run `0005` → run the seed → deploy the code
  that reads from the DB → delete the constant. The numbers stay in git
  history; rewriting history is out of scope. The `DefaultCategoryTotals`
  seed below goes in the same uncommitted file.
- **Today's defaults.** To keep every month from 2025-07 on showing the
  targets the app shows today, also seed `DefaultCategoryTotals` as
  `account='private'`, `effective_from = 2025-07-01` rows. *Our call.*
- **localStorage values.** A one-time "import from this browser" button on
  `/budget`, shown only when `localStorage.budgetOverrides` exists. It
  maps:
  - `default` values → upsert into `budgets`, `account='private'`,
    `effective_from = 2025-07-01`, overwriting the seeded
    `DefaultCategoryTotals` value for those categories. Result: from
    2025-07 on, targets equal exactly what `getBudgetForMonth` shows
    today. *Our call; the owner can edit afterwards.*
  - `YYYY-MM` entries → `budget_exceptions`, `account='private'`.
  On success, it removes the localStorage key.
- Then delete `useBudgetOverrides`, `BUDGET_STORAGE_KEY`,
  `DefaultCategoryTotals`, `getBudgetForMonth`, and the whole
  `src/constants/budget.js` file once nothing imports it.

### Cleanup

- Remove `Budget` import and the `temporalBudget` / `budget` memos from
  `src/components/organisms/table.jsx`.
- Update `ARCHITECTURE.md` (budget no longer a constant; new tables,
  `/budget` page) and tick the budget items in `REFACTOR.md`.

## Testing

- Unit tests for the resolve logic in `src/utils/budget.js`:
  effective-from chain, exception wins, no-target, `all` sums, months
  before the first value.
- Existing `src/features/ExpensesExplorer/index.test.jsx` updated for
  targets passed as props instead of localStorage.
- Manual check in the preview: Home Budget tab per account, `/budget`
  grid and editor, chart target line.

## Calls made without the owner

- Home with no `account` filter shows all accounts' actuals, so it is
  compared against the `all` target.
- Income / expense / bottom-line target totals sum only the categories
  that have a target.
- From 2025-07 on, seeded targets reproduce what the app shows today
  (see "One-time migration"). Seeded zeros (vacation, wedding, games,
  tech, online, entertainment, …) are imported as real 0 targets, so any
  spending there now shows as over. The owner can switch them to "no
  target" in the editor.
- `shared` and `wife` start with no budget; their columns show actuals
  only until targets are set.

## Left to the builder

- SQL vs. JS for target resolution.
- Exact colours/thresholds for under/over (follow the existing
  `InfoDisplay` styling and the categorical palette in
  `CategoryAnalytics`).
- Grid behaviour on mobile (horizontal scroll is fine).
- Order of work and how to split commits/PRs.
