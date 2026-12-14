import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './icons';

/** Bottom sheet on phones, centred dialog on wider screens. Built on <dialog> for focus trapping and Esc. */
export function Sheet(props: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const openRef = useRef(props.open);
  openRef.current = props.open;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);
  // Esc closes the sheet even when focus has fallen out of it (e.g. onto <body> after a button disables itself).
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;
  useEffect(() => {
    if (!props.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const d = ref.current;
      if (d && !d.contains(document.activeElement)) {
        e.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [props.open]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={props.title}
      // Only report closes the user made (Esc, backdrop); not ones caused by `open` turning false.
      onClose={() => {
        if (openRef.current) props.onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) props.onClose(); // tap on backdrop
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2>{props.title}</h2>
          <button className="btn ghost icon-btn" onClick={props.onClose} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </header>
        {props.children}
      </div>
    </dialog>
  );
}
