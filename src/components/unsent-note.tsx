// Hinweis unter dem Schreibfeld, wenn nach einem Neuladen ein Text zurückgekommen ist, der nie bestätigt wurde
export function UnsentNote({ show, className = "" }: { show: boolean; className?: string }) {
  if (!show) return null;
  return (
    <p role="status" className={`text-xs text-muted ${className}`}>
      Dein letzter Text wurde nicht bestätigt und steht wieder im Feld. Steht er schon da, lösch ihn einfach.
    </p>
  );
}
