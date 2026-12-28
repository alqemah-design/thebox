// A small «؟» button beside a control in the phone app: pressing it shows a short explanation under
// it (and pressing again hides it). The app keeps its screens to clear buttons; the long text stays
// on the website (client/src/Landing.tsx), where search engines read it.
import { useId, useState, type ReactNode } from 'react';

export function HelpButton({ label, open, onToggle, controls }: { label: string; open: boolean; onToggle: () => void; controls: string }) {
  return (
    <button type="button" className={`help-btn ${open ? 'on' : ''}`} aria-expanded={open} aria-controls={controls} aria-label={`شرح: ${label}`} onClick={onToggle} data-testid="help-btn">
      ؟
    </button>
  );
}

/** A row: the control, then «؟»; the explanation opens under the row. */
export function WithHelp({ label, help, children }: { label: string; help: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="with-help">
      <div className="with-help-row">
        {children}
        <HelpButton label={label} open={open} onToggle={() => setOpen((o) => !o)} controls={id} />
      </div>
      {open && <p id={id} className="help-text" role="note" data-testid="help-text">{help}</p>}
    </div>
  );
}
