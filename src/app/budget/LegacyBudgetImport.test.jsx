import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { LegacyBudgetImport } from './LegacyBudgetImport';

const importLegacyBudgets = jest.fn();
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
const { toast } = jest.requireMock('sonner');

afterEach(() => window.localStorage.clear());

describe('LegacyBudgetImport', () => {
    it('renders nothing without old budgets in this browser', () => {
        render(<LegacyBudgetImport importLegacyBudgets={importLegacyBudgets} />);
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('imports the old budgets and clears them on success', async () => {
        window.localStorage.setItem('budgetOverrides', JSON.stringify({ default: { groceries: 900 } }));
        importLegacyBudgets.mockResolvedValue({ ok: true, data: { imported: 1 } });
        render(<LegacyBudgetImport importLegacyBudgets={importLegacyBudgets} />);

        fireEvent.click(await screen.findByRole('button', { name: /ייבוא/ }));

        await waitFor(() => expect(window.localStorage.getItem('budgetOverrides')).toBeNull());
        expect(importLegacyBudgets).toHaveBeenCalledWith({
            budgets: [{ account: 'private', category: 'groceries', amount: 900, effectiveFrom: '2025-07' }],
            exceptions: [],
        });
        expect(mockRefresh).toHaveBeenCalled();
    });

    it('keeps the old budgets when the import fails', async () => {
        window.localStorage.setItem('budgetOverrides', JSON.stringify({ default: { groceries: 900 } }));
        importLegacyBudgets.mockResolvedValue({ ok: false, error: 'boom' });
        render(<LegacyBudgetImport importLegacyBudgets={importLegacyBudgets} />);

        fireEvent.click(await screen.findByRole('button', { name: /ייבוא/ }));

        await waitFor(() => expect(importLegacyBudgets).toHaveBeenCalled());
        expect(window.localStorage.getItem('budgetOverrides')).not.toBeNull();
    });

    it('re-enables the button and shows an error when the request fails', async () => {
        window.localStorage.setItem('budgetOverrides', JSON.stringify({ default: { groceries: 900 } }));
        importLegacyBudgets.mockRejectedValueOnce(new Error('network down'));
        render(<LegacyBudgetImport importLegacyBudgets={importLegacyBudgets} />);

        const button = await screen.findByRole('button', { name: /ייבוא/ });
        fireEvent.click(button);

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('network down')));
        expect(button).not.toBeDisabled();
        expect(window.localStorage.getItem('budgetOverrides')).not.toBeNull();
    });
});
