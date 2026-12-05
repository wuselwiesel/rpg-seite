"use client";

// Fenster über der Seite: öffnet sich beim Einhängen, schließt per Escape, Klick daneben oder close() und meldet das.
export function Modal({ label, onClose, className, children }: { label: string; onClose: () => void; className: string; children: React.ReactNode }) {
  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      aria-label={label}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className={`m-auto max-h-[90dvh] overflow-y-auto p-0 backdrop:bg-black/50 ${className}`}
    >
      {children}
    </dialog>
  );
}
