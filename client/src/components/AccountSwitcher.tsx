import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { accountLabel, type SharedAccount } from '../lib/team';

// The dashboard's account switcher (README part 154): shown only to someone who has access to another account.
// A native <select>: keyboard, screen readers and phones get their own familiar control.

export default function AccountSwitcher({ accounts, current, onChange, compact }: {
  accounts: SharedAccount[];
  /** null = the person's own account */
  current: string | null;
  onChange: (owner: string | null) => void;
  compact?: boolean;
}) {
  const id = useId();
  const hintId = useId();
  if (accounts.length === 0) return null;
  const shown = current ? accounts.find((a) => a.ownerEmail === current) ?? null : null;
  return (
    <div className={`acct-switch ${compact ? 'acct-switch-compact' : ''}`}>
      <label htmlFor={id} className="acct-switch-label">החשבון שמוצג</label>
      <div className="acct-switch-box">
        <select id={id} value={current ?? ''} onChange={(e) => onChange(e.target.value || null)} title={shown ? accountLabel(shown) : 'החשבון שלי'} aria-describedby={shown ? hintId : undefined}>
          <option value="">החשבון שלי</option>
          {accounts.map((a) => <option key={a.ownerEmail} value={a.ownerEmail}>{accountLabel(a)}</option>)}
        </select>
        <ChevronDown size={16} aria-hidden className="acct-switch-chev" />
      </div>
      {shown && <p id={hintId} className="acct-switch-hint">בעלי החשבון: <span dir="ltr">{shown.ownerEmail}</span></p>}
    </div>
  );
}
