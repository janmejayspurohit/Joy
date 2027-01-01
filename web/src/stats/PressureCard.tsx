import { useEffect, useRef, useState, type ReactElement } from 'react';
import { PressureEye } from './PressureEye.tsx';
import './stats.css';

export function PressureCard(): ReactElement {
  const [reason, setReason] = useState<string>();
  const card = useRef<HTMLElement>(null);
  useEffect(function load() { void window.joyStats?.alert().then(setReason); }, []);
  useEffect(function show() { if (reason && card.current) window.joyStats?.ready(card.current.offsetHeight); }, [reason]);
  return (
    <main ref={card} className="pressure-card" role="alert">
      <PressureEye level={2} />
      <div><h1>Your Mac is under heavy pressure</h1><p>{reason}</p></div>
      <footer>
        <button type="button" onClick={() => window.joyStats?.showGraphs()}>Show the graphs</button>
        <button type="button" onClick={() => window.close()}>Dismiss</button>
      </footer>
    </main>
  );
}
