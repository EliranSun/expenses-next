import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { buildSpendingStats } from '@/utils/budgetStats';
import { BudgetEditor } from './BudgetEditor';

const setBudget = jest.fn();
const deleteBudget = jest.fn();
const setBudgetException = jest.fn();
const deleteBudgetException = jest.fn();
const actions = { setBudget, deleteBudget, setBudgetException, deleteBudgetException };
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
const { toast } = jest.requireMock('sonner');

const entries = {
    budgets: [
        { category: 'groceries', amount: 1000, effectiveFrom: '2025-01' },
        { category: 'groceries', amount: 800, effectiveFrom: '2026-03' },
    ],
    exceptions: [],
};

const renderEditor = () => render(<BudgetEditor account="private" entries={entries} actions={actions} currentMonth="2026-11" />);
const editRow = (name) => within(screen.getByRole('region', { name: 'עריכת תקציב' })).getByRole('group', { name });

beforeEach(() => {
    setBudget.mockResolvedValue({ ok: true });
    setBudgetException.mockResolvedValue({ ok: true });
    deleteBudget.mockResolvedValue({ ok: true });
});

describe('BudgetEditor', () => {
    it('shows value history per category', () => {
        renderEditor();
        const row = editRow('מצרכים');
        expect(row).toHaveTextContent('2025-01');
        expect(row).toHaveTextContent('2026-03');
        expect(within(row).getByText(/1,000/)).toBeInTheDocument();
    });

    it('saving calls setBudget with amount and start month', async () => {
        renderEditor();
        const row = within(editRow('מצרכים'));
        expect(row.getByLabelText('החל מ')).toHaveValue('2026-11');
        fireEvent.change(row.getByLabelText('סכום'), { target: { value: '900' } });
        fireEvent.click(row.getByRole('button', { name: 'שמור' }));

        await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
        expect(setBudget).toHaveBeenCalledWith({ account: 'private', category: 'groceries', amount: 900, effectiveFrom: '2026-11' });
    });

    it('stop budgeting calls setBudget with null amount', async () => {
        renderEditor();
        const row = within(editRow('מצרכים'));
        fireEvent.change(row.getByLabelText('החל מ'), { target: { value: '2027-01' } });
        fireEvent.click(row.getByRole('button', { name: 'הפסק לתקצב' }));

        await waitFor(() => expect(setBudget).toHaveBeenCalledWith({
            account: 'private', category: 'groceries', amount: null, effectiveFrom: '2027-01',
        }));
    });

    it('deleting a history entry calls deleteBudget', async () => {
        renderEditor();
        fireEvent.click(within(editRow('מצרכים')).getByRole('button', { name: /הסר 2025-01/ }));

        await waitFor(() => expect(deleteBudget).toHaveBeenCalledWith({
            account: 'private', category: 'groceries', effectiveFrom: '2025-01',
        }));
    });

    it('exception section calls setBudgetException for the chosen month', async () => {
        renderEditor();
        const section = within(screen.getByRole('region', { name: 'חריגה לחודש אחד' }));
        fireEvent.change(section.getByLabelText('חודש'), { target: { value: '2026-12' } });
        const row = within(section.getByRole('group', { name: 'מצרכים' }));
        expect(row.getByLabelText('סכום')).toHaveAttribute('placeholder', '800');
        fireEvent.change(row.getByLabelText('סכום'), { target: { value: '2000' } });
        fireEvent.click(row.getByRole('button', { name: 'שמור' }));

        await waitFor(() => expect(setBudgetException).toHaveBeenCalledWith({
            account: 'private', category: 'groceries', amount: 2000, month: '2026-12',
        }));
    });

    it('drops unsaved amounts when the account changes', () => {
        const { rerender } = renderEditor();
        const exceptionRow = () => within(screen.getByRole('region', { name: 'חריגה לחודש אחד' })).getByRole('group', { name: 'מצרכים' });
        const amounts = () => [editRow('מצרכים'), exceptionRow()].map((row) => within(row).getByLabelText('סכום'));
        amounts().forEach((input) => fireEvent.change(input, { target: { value: '900' } }));

        rerender(<BudgetEditor account="shared" entries={{ budgets: [], exceptions: [] }} actions={actions} currentMonth="2026-11" />);

        amounts().forEach((input) => expect(input).toHaveValue(null));
    });

    it('shows an error when the save request itself fails', async () => {
        setBudget.mockRejectedValueOnce(new Error('network down'));
        renderEditor();
        const row = within(editRow('מצרכים'));
        fireEvent.change(row.getByLabelText('סכום'), { target: { value: '900' } });
        fireEvent.click(row.getByRole('button', { name: 'שמור' }));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('network down')));
        expect(mockRefresh).not.toHaveBeenCalled();
    });
});

describe('spending figures', () => {
    const month = (key, totals) => Object.entries(totals)
        .map(([category, total]) => ({ month: key, category, total, count: 20 }));
    const stats = buildSpendingStats({
        currentMonth: '2026-11',
        rows: [
            ...month('2025-11', { groceries: 1500 }),
            ...month('2026-06', { groceries: 600, income: 9000 }),
            ...month('2026-07', { groceries: 700, income: 12000, vacation: 4000 }),
            { month: '2026-08', category: 'groceries', total: 40, count: 1 },
            ...month('2026-09', { groceries: 1000, income: 12000 }),
            ...month('2026-10', { groceries: 1200, income: 12000 }),
        ],
    });
    const renderWithStats = (props = {}) => render(
        <BudgetEditor account="private" entries={entries} actions={actions} currentMonth="2026-11" stats={stats} {...props} />,
    );

    it('shows typical, average, recent and last-month spending', () => {
        renderWithStats();
        const row = editRow('מצרכים');
        expect(row).toHaveTextContent('חודש טיפוסי1,000');
        expect(row).toHaveTextContent('ממוצע חודשי1,000');
        expect(row).toHaveTextContent('ממוצע 3 אחרונים967');
        expect(row).toHaveTextContent(/אוק׳ 261,200/);
        expect(row).toHaveTextContent('מ-600 עד 1,500');
    });

    it('checks the current target against past months, then the typed amount', () => {
        renderWithStats();
        const row = editRow('מצרכים');
        expect(row).toHaveTextContent('800 היה מספיק ב-2 מתוך 5 חודשים');
        expect(row).toHaveTextContent('חריגה ממוצעת בשאר: 433');

        fireEvent.change(within(row).getByLabelText('סכום'), { target: { value: '1200' } });
        expect(row).toHaveTextContent('1,200 היה מספיק ב-4 מתוך 5 חודשים');
    });

    it('words the check as reaching the amount for income', () => {
        renderWithStats();
        const row = editRow('הכנסה');
        fireEvent.change(within(row).getByLabelText('סכום'), { target: { value: '10000' } });
        expect(row).toHaveTextContent('10,000 הושג ב-3 מתוך 5 חודשים');
    });

    it('shows spending per active month instead of a zero median for occasional categories', () => {
        renderWithStats();
        const row = editRow('חופשה');
        expect(row).not.toHaveTextContent('חודש טיפוסי');
        expect(row).toHaveTextContent('בחודש עם הוצאה4,000');
        expect(row).toHaveTextContent('הוצאה ב-1 מתוך 5 חודשים');
    });

    it('says so when a category had no spending', () => {
        renderWithStats();
        expect(editRow('משחקים')).toHaveTextContent('אין הוצאות ב-5 החודשים שנבדקו');
    });

    it('names the months left out for missing data', () => {
        renderWithStats();
        const section = screen.getByRole('region', { name: 'עריכת תקציב' });
        expect(within(section).getByText(/לא נכללו/)).toHaveTextContent('אוג׳ 26');
    });

    it('shows the same month last year on exception rows', () => {
        renderWithStats();
        const section = within(screen.getByRole('region', { name: 'חריגה לחודש אחד' }));
        expect(section.getByRole('group', { name: 'מצרכים' })).toHaveTextContent('נוב׳ 25: 1,500');
    });

    it('shows spending per active month on exception rows of occasional categories', () => {
        renderWithStats();
        const row = within(screen.getByRole('region', { name: 'חריגה לחודש אחד' })).getByRole('group', { name: 'חופשה' });
        expect(row).toHaveTextContent('בחודש עם הוצאה: 4,000');
        expect(row).not.toHaveTextContent('חודש טיפוסי');
    });

    it('says so on exception rows of categories with no spending', () => {
        renderWithStats();
        const row = within(screen.getByRole('region', { name: 'חריגה לחודש אחד' })).getByRole('group', { name: 'משחקים' });
        expect(row).toHaveTextContent('אין הוצאות ב-5 החודשים שנבדקו');
        expect(row).not.toHaveTextContent('בחודש עם הוצאה');
    });

    it('explains missing figures when the account has no data', () => {
        renderWithStats({ stats: buildSpendingStats({ rows: [], currentMonth: '2026-11' }) });
        expect(screen.getByText(/אין נתוני הוצאות/)).toBeInTheDocument();
        expect(editRow('מצרכים')).not.toHaveTextContent('ממוצע');
    });
});
