import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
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
