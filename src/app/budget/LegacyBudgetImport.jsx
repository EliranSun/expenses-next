"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { mapLegacyOverrides } from "@/utils/budget";
import keys from "@/app/he.json";

// Where the old /budget page kept its values, in this browser only.
const LEGACY_STORAGE_KEY = "budgetOverrides";

const readLegacy = () => {
    try {
        const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

// One-time move of the old localStorage budgets into the DB. Shown only in a
// browser that still has them; the key is removed once the import succeeds.
export function LegacyBudgetImport({ importLegacyBudgets }) {
    const router = useRouter();
    const [legacy, setLegacy] = useState(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        setLegacy(readLegacy());
    }, []);

    if (!legacy) return null;

    const onImport = async () => {
        setBusy(true);
        let res;
        try {
            res = await importLegacyBudgets(mapLegacyOverrides(legacy));
        } catch (error) {
            res = { ok: false, error: error?.message };
        }
        setBusy(false);
        if (!res?.ok) {
            toast.error(`${keys.budget_save_failed}: ${res?.error ?? ""}`);
            return;
        }
        window.localStorage.removeItem(LEGACY_STORAGE_KEY);
        setLegacy(null);
        toast.success(keys.budget_import_done);
        router.refresh();
    };

    return (
        <div className="flex flex-wrap items-center gap-3 text-sm bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
            <span>{keys.budget_import_hint}</span>
            <button
                type="button"
                disabled={busy}
                onClick={onImport}
                className="px-3 py-1 rounded-lg bg-amber-500 text-white disabled:opacity-40">
                {keys.budget_import}
            </button>
        </div>
    );
}
