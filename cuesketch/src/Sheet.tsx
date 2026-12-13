import { useEffect, useRef, type ReactNode } from 'react';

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
          <button className="btn ghost" onClick={props.onClose} aria-label="Close">
            ✕
          </button>
        </header>
        {props.children}
      </div>
    </dialog>
  );
}
