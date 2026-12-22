import { useState } from 'react';
import { ExternalLink, NotebookPen, Store } from 'lucide-react';
import { authFetch } from '../../../lib/api';
import { MANUAL_CATEGORIES, OTHER_CATEGORY, validateManualBusiness, type ManualField } from '../../../lib/manualBusiness';
import { TextArea } from '../../v3/autopilot/CardFields';
import HoursField from '../../v3/autopilot/HoursField';
import { hoursProblems } from '../../v3/autopilot/format';
import type { Truth, TruthHours } from '../../v3/autopilot/types';
import { row } from '../ia';
import { Row, Rows, Sheet, useToast } from '../ui';
import type { SeoData } from '../types';

// GX-08 (README part 177): a subscriber whose business has no Google listing yet.
//   (a) a short guide to open one (business.google.com/create), with what to expect from Google's verification;
//   (b) "בינתיים: פרטי העסק ידנית": a short form (name, type, city, phone, WhatsApp, services, hours, a few words)
//       that saves approved business details (POST /api/seo/truth/manual), so the included site can be created now.
//       The posts start once the listing is connected: connecting merges Google's details and asks once to approve.

/** A card the owner typed in by hand, with no listing connected yet. */
export const isManualTruth = (t: Truth | null | undefined): boolean => !!t && t.card.source === 'manual' && !t.location;

export function NoCardGuide({ onManual }: { onManual?: () => void }) {
  return (
    <div className="v4-stack">
      <p className="v4-lead">הכרטיס בגוגל הוא מה שלקוחות רואים כשהם מחפשים אתכם בגוגל ובמפות. את הכרטיס פותחים בעלי העסק בעצמם, בחינם. כך זה עובד:</p>
      <ol className="v4-list">
        <li>פותחים כרטיס בגוגל<span>בוחרים שם, סוג עסק, ואם אתם מגיעים ללקוחות: אזור שירות במקום כתובת. לוקח כמה דקות.</span></li>
        <li>מאמתים שזה העסק שלכם<span>גוגל מבקשת אימות: סרטון קצר, שיחה או מסרון, ולפעמים גלויה בדואר. זה לוקח בדרך כלל כמה ימים, ולפעמים יותר.</span></li>
        <li>חוזרים לכאן ומחברים<span>בלחיצה על "חיבור הכרטיס בגוגל". Pagey קורא את הפרטים, אתם מאשרים פעם אחת, והפוסטים מתחילים.</span></li>
      </ol>
      <a className="v4-btn v4-pri" href="https://business.google.com/create" target="_blank" rel="noopener noreferrer">
        פתיחת כרטיס בגוגל<ExternalLink size={18} aria-hidden /><span className="sr-only"> (נפתח בלשונית חדשה)</span>
      </a>
      {onManual && (
        <div className="v4-card v4-pad v4-mt">
          <p className="v4-t">בינתיים: פרטי העסק ידנית</p>
          <p className="v4-sub">לא צריך לחכות לגוגל. כתבו את פרטי העסק, ו-Pagey ייצור את האתר כבר עכשיו.</p>
          <button type="button" className="v4-btn v4-sec" onClick={onManual}><NotebookPen size={18} aria-hidden />{row('home.manual').label}</button>
        </div>
      )}
    </div>
  );
}

const ERR_ORDER: ManualField[] = ['name', 'category', 'categoryOther', 'city', 'phone', 'whatsapp', 'services', 'hours', 'description'];

/** The short form. Prefilled from a manual card already saved; the same rules as the server (lib/manualBusiness.ts). */
export function ManualForm({ seo, onSaved }: { seo: SeoData; onSaved: () => void }) {
  const toast = useToast();
  const t = seo.auto.truth.status === 'ok' ? seo.auto.truth.data : null;
  const c = t && isManualTruth(t) ? t.card : null;
  const known = c ? MANUAL_CATEGORIES.includes(c.category) : true;
  const [f, setF] = useState({
    name: c?.name ?? '', category: c ? (known ? c.category : OTHER_CATEGORY) : '', categoryOther: c && !known ? c.category : '',
    city: c?.city ?? '', phone: c?.phone ?? '', whatsapp: c?.extraPhones?.[0] ?? '',
    services: (c?.services ?? []).map((s) => s.name).join('\n'), description: c?.description ?? '',
  });
  const [hours, setHours] = useState<TruthHours[]>(c?.hours ?? []);
  const [errors, setErrors] = useState<Partial<Record<ManualField, string>>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const problems = hoursProblems(hours);

  const submit = async () => {
    const body = { ...f, hours };
    const v = validateManualBusiness(body);
    if (!v.ok || Object.keys(problems).length) {
      const errs = { ...v.errors, ...(Object.keys(problems).length ? { hours: 'יש שעות שצריך לתקן.' } : {}) };
      setErrors(errs);
      const first = ERR_ORDER.find((k) => errs[k]);
      if (first) document.getElementById(`v4-m-${first}`)?.focus();
      return;
    }
    setErrors({}); setBusy(true);
    try {
      if (seo.preview) { toast('בתצוגה לדוגמה שום דבר לא נשמר.'); return; }
      const r = await authFetch('/api/seo/truth/manual', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const b = await r.json().catch(() => ({})) as { error?: string; fields?: Partial<Record<ManualField, string>> };
      if (!r.ok) { if (b.fields) setErrors(b.fields); toast(b.error ?? 'השמירה נכשלה. נסו שוב.'); return; }
      toast('פרטי העסק נשמרו. אפשר ליצור את האתר.');
      seo.auto.reload();
      onSaved();
    } catch { toast('השמירה נכשלה. בדקו את החיבור לאינטרנט ונסו שוב.'); } finally { setBusy(false); }
  };

  const err = (k: ManualField) => errors[k] ? <p className="v4-err" id={`v4-m-${k}-e`} role="alert">{errors[k]}</p> : null;
  const desc = (k: ManualField) => (errors[k] ? `v4-m-${k}-e` : undefined);
  return (
    <form className="v4-stack v4-form dv3-skin" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <p className="v4-lead">מהפרטים האלה Pagey כותב את האתר. אחרי שתחברו את הכרטיס בגוגל, תעברו עליהם פעם אחת מול מה שבגוגל, ואז יתחילו הפוסטים.</p>
      <label className="v4-field">שם העסק
        <input id="v4-m-name" value={f.name} maxLength={120} autoComplete="organization" onChange={(e) => set('name')(e.target.value)} aria-invalid={!!errors.name} aria-describedby={desc('name')} />
      </label>
      {err('name')}
      <label className="v4-field">מה העסק עושה
        <select id="v4-m-category" value={f.category} onChange={(e) => set('category')(e.target.value)} aria-invalid={!!errors.category} aria-describedby={desc('category')}>
          <option value="">בחרו מהרשימה</option>
          {MANUAL_CATEGORIES.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      {err('category')}
      {f.category === OTHER_CATEGORY && (
        <>
          <label className="v4-field">במילה או שתיים
            <input id="v4-m-categoryOther" value={f.categoryOther} maxLength={60} onChange={(e) => set('categoryOther')(e.target.value)} aria-invalid={!!errors.categoryOther} aria-describedby={desc('categoryOther')} />
          </label>
          {err('categoryOther')}
        </>
      )}
      <label className="v4-field">עיר או אזור
        <input id="v4-m-city" value={f.city} maxLength={60} autoComplete="address-level2" onChange={(e) => set('city')(e.target.value)} aria-invalid={!!errors.city} aria-describedby={desc('city')} />
      </label>
      {err('city')}
      <label className="v4-field">טלפון
        <input id="v4-m-phone" type="tel" dir="ltr" inputMode="tel" autoComplete="tel" value={f.phone} maxLength={20} onChange={(e) => set('phone')(e.target.value)} aria-invalid={!!errors.phone} aria-describedby={desc('phone')} />
      </label>
      {err('phone')}
      <label className="v4-field">וואטסאפ (אם שונה מהטלפון)
        <input id="v4-m-whatsapp" type="tel" dir="ltr" inputMode="tel" value={f.whatsapp} maxLength={20} onChange={(e) => set('whatsapp')(e.target.value)} aria-invalid={!!errors.whatsapp} aria-describedby={desc('whatsapp')} />
      </label>
      {err('whatsapp')}
      <div id="v4-m-services" tabIndex={-1}>
        <TextArea label="שירותים" hint="כל שירות בשורה משלו, למשל: תיקון נזילות" value={f.services} max={1300} rows={4} onChange={set('services')} />
      </div>
      {err('services')}
      <div id="v4-m-hours" tabIndex={-1}><HoursField value={hours} onChange={setHours} problems={problems} /></div>
      {err('hours')}
      <div id="v4-m-description" tabIndex={-1}>
        <TextArea label="כמה מילים על העסק (לא חובה)" hint="מה אתם עושים, למי ואיפה. Pagey לא מוסיף דברים שלא כתבתם." value={f.description} max={750} rows={3} onChange={set('description')} />
      </div>
      {err('description')}
      <button type="submit" className="v4-btn v4-pri" disabled={busy} aria-busy={busy}>{busy ? 'שומרים…' : 'שמירת פרטי העסק'}</button>
    </form>
  );
}

/** The home, step 1 of the setup (not connected, nothing read yet): the two ways forward without a listing. */
export function NoCardRows({ seo }: { seo: SeoData }) {
  const [sheet, setSheet] = useState<'guide' | 'manual' | null>(null);
  return (
    <div className="v4-mt">
      <Rows label="אין לכם כרטיס בגוגל?">
        <Row id="home.nocard" icon={Store} onClick={() => setSheet('guide')} />
        <Row id="home.manual" icon={NotebookPen} onClick={() => setSheet('manual')} />
      </Rows>
      <Sheet open={sheet === 'guide'} title={row('home.nocard').label} onClose={() => setSheet(null)}>
        <NoCardGuide onManual={() => setSheet('manual')} />
      </Sheet>
      <Sheet open={sheet === 'manual'} title={row('home.manual').label} onClose={() => setSheet(null)}>
        <ManualForm seo={seo} onSaved={() => setSheet(null)} />
      </Sheet>
    </div>
  );
}
