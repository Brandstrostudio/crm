import React, { useEffect, useState } from 'react';

const P = {
  plus: 'M12 5v14M5 12h14', refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6', out: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3', alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2', chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  rupee: 'M6 3h12M6 8h12M6 13l8.5 8M6 13h3a4 4 0 0 0 0-10', star: 'M12 2l3 6.9 7.4.6-5.6 4.8 1.7 7.2L12 17.8 5.5 21.5l1.7-7.2L1.6 9.5 9 8.9z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z',
  doc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8', users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  check: 'M20 6 9 17l-5-5', bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0', bolt: 'M13 2 3 14h9l-1 8 10-12h-9z', flame: 'M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-6 6-6 10-1-1-2-2-2-4-2 2-3 4-3 6 0 4 4 7 9 7z', crown: 'M2 18h20M3 7l5 5 4-7 4 7 5-5-2 11H5z', up: 'M12 19V5M5 12l7-7 7 7', back: 'M15 18l-6-6 6-6', fwd: 'M9 18l6-6-6-6', menu: 'M3 6h18M3 12h18M3 18h18', trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3', medal: 'M7 2l3 6M17 2l-3 6M12 22a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 13v5', note: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'
};
export const Icon = ({ n, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n] || ''} /></svg>
);

export function Sheet({ open, onClose, children }) {
  useEffect(() => { document.body.style.overflow = open ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [open]);
  return (
    <>
      <div id="shade" style={{ display: open ? 'block' : 'none' }} onClick={onClose} />
      <div id="sheet" role="dialog" aria-modal="true" style={{ display: open ? 'block' : 'none' }}>{open ? <><div className="sheet-top"><button className="backbtn" onClick={onClose}><Icon n="back" size={16} /> Back</button></div>{children}</> : null}</div>
    </>
  );
}
export const Toast = ({ text }) => <div id="toast" style={{ display: text ? 'block' : 'none' }} role="status">{text}</div>;
export const Field = ({ label, children }) => <div className="field"><label>{label}</label>{children}</div>;

// true when the screen is at least `px` wide (laptop / desktop layout)
export function useWide(px = 1100) {
  const q = `(min-width:${px}px)`;
  const [w, setW] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => setW(m.matches); m.addEventListener('change', f); f(); return () => m.removeEventListener('change', f); }, [q]);
  return w;
}
