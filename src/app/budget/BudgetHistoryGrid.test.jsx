import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { BudgetHistoryGrid } from './BudgetHistoryGrid';

const grid = {
    rows: [
        {
            category: 'groceries',
            cells: [{ month: '2026-01', actual: 1200, target: 1000, status: 'missed' }],
        },
        {
            category: 'restaurants',
            cells: [{ month: '2026-01', actual: 300, target: undefined, status: 'none' }],
        },
    ],
    totals: {
        income: { cells: [{ month: '2026-01', actual: 0, target: undefined, status: 'none' }] },
        expenses: { cells: [{ month: '2026-01', actual: 1500, target: 1000, status: 'missed' }] },
        net: { cells: [{ month: '2026-01', actual: -1500, target: -1000, status: 'missed' }] },
    },
};

describe('BudgetHistoryGrid', () => {
    it('renders a dash for a no-target cell', () => {
        render(<BudgetHistoryGrid grid={grid} months={['2026-01']} account="private" />);
        const row = screen.getByRole('row', { name: /מסעדות/ });
        expect(within(row).getByText('—')).toBeInTheDocument();
    });

    it('links a category row to its trend', () => {
        render(<BudgetHistoryGrid grid={grid} months={['2026-01']} account="private" />);
        expect(screen.getByRole('link', { name: /מצרכים/ }))
            .toHaveAttribute('href', expect.stringContaining('/categories?category=groceries'));
    });

    it('links a cell to that month\'s transactions', () => {
        render(<BudgetHistoryGrid grid={grid} months={['2026-01']} account="shared" />);
        const row = screen.getByRole('row', { name: /מצרכים/ });
        const cellLink = within(row).getAllByRole('link').find((a) => a.getAttribute('href').startsWith('/?'));
        expect(cellLink).toHaveAttribute('href', '/?year=26&month=01&account=shared&category=groceries');
    });
});
