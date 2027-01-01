import type { ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

// The tiles under the menu bar and the pressure card are small windows of their own.
const PAGES: Record<string, () => Promise<ComponentType>> = {
  '#stats': async () => (await import('./stats/StatsPanel.tsx')).StatsPanel,
  '#pressure': async () => (await import('./stats/PressureCard.tsx')).PressureCard,
};

const root = document.getElementById('root');
const Page = await (PAGES[location.hash]?.() ?? import('./App.tsx').then(({ App }) => App));
if (root) createRoot(root).render(<Page />);
