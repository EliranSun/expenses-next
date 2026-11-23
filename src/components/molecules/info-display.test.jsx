import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import InfoDisplay from './info-display';

describe('InfoDisplay targets', () => {
    it('shows dash and no bar without a target', () => {
        render(<InfoDisplay label="מצרכים" amount={120} />);

        expect(screen.queryByTestId('progress')).not.toBeInTheDocument();
        expect(screen.getAllByTestId('currency-amount')).toHaveLength(1);
        expect(screen.getByText('—')).toBeInTheDocument();
    });

    it('zero target with spending is over', () => {
        render(<InfoDisplay label="חופשה" amount={50} outOf={0} />);

        expect(screen.getByTestId('progress')).toHaveClass('bg-red-500');
        expect(screen.getByTestId('progress')).toHaveStyle({ width: '100%' });
        expect(screen.getByText('100%')).toBeInTheDocument();
    });

    it('zero target without spending is within', () => {
        render(<InfoDisplay label="חופשה" amount={0} outOf={0} />);

        expect(screen.getByTestId('progress')).toHaveClass('bg-green-500');
        expect(screen.getByText('0%')).toBeInTheDocument();
    });

    it('regular target shows the share spent', () => {
        render(<InfoDisplay label="מצרכים" amount={50} outOf={200} />);

        expect(screen.getByTestId('progress')).toHaveStyle({ width: '25%' });
        expect(screen.getAllByTestId('currency-amount')).toHaveLength(2);
    });
});
