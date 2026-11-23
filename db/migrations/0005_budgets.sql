-- Budgets per account group, stored in the DB instead of localStorage.
--
-- budgets: a value applies from effective_from (the 1st of a month) until a
-- later row for the same account + category replaces it, so editing a budget
-- never changes the target past months had. amount NULL = "no target" from
-- that month on; 0 is a real target ("spend nothing").
--
-- budget_exceptions: a value for one month only; wins over budgets for that
-- month. amount NULL = "no target" for that month.
--
-- 'all' is never stored; the app sums the three groups.
--
-- Deploy order:
--   1. Run this file.
--   2. Run db/seeds/budgets_seed.sql by hand (local only, git-ignored: it
--      holds the real budget numbers).
--   3. Deploy the code that reads budgets from the DB.
--   4. Open /budget in the browser that holds the old localStorage budgets
--      and click "import from this browser".

BEGIN;

CREATE TABLE IF NOT EXISTS budgets (
    id SERIAL PRIMARY KEY,
    account TEXT NOT NULL CHECK (account IN ('private', 'shared', 'wife')),
    category TEXT NOT NULL,
    amount NUMERIC,
    effective_from DATE NOT NULL CHECK (EXTRACT(DAY FROM effective_from) = 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (account, category, effective_from)
);

CREATE TABLE IF NOT EXISTS budget_exceptions (
    id SERIAL PRIMARY KEY,
    account TEXT NOT NULL CHECK (account IN ('private', 'shared', 'wife')),
    category TEXT NOT NULL,
    month DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
    amount NUMERIC,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (account, category, month)
);

COMMIT;
