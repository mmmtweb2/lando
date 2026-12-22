import { useId, useState } from 'react';
import { Globe, Images, PauseCircle, PlayCircle, ShieldCheck } from 'lucide-react';
import { PageLinkSection } from '../../v3/autopilot/PageLinkSection';
import { AUTOMATION, POSTS_OPTIONS, REPLIES_OPTIONS } from '../../v3/autopilotCopy';
import type { AutomationPatch } from '../../v3/autopilot/types';
import { useV4 } from '../DashboardV4';
import { row } from '../ia';
import { pauseLine } from '../replies';
import { Help, Row, Rows, Screen, Sheet, useToast } from '../ui';
import type { SeoData } from '../types';

// "מה Pagey עושה לבד" (actions.md 2.5, README part 177): one clear choice per item, saved the moment it is made.
//   פוסט שבועי בגוגל · תשובות לביקורות · האתר בכפתור "אתר" · תמונות מהאתר לכרטיס · הפסקה זמנית של Pagey (new)
// The two site rows open the SAME sheet as in גוגל › עוד אפשרויות (one editor, two places).

function Choice<T extends string>({ id, options, value, disabled, onPick }: { id: string; options: { value: T; label: string; hint: string }[]; value: T; disabled: boolean; onPick: (v: T) => void }) {
  const name = useId();
  const r = row(id);
  return (
    <fieldset className="v4-card v4-choice" data-row={id}>
      <legend className="sr-only">{r.label}</legend>
      <div className="v4-choice-head" aria-hidden>
        <span className="v4-grow"><span className="v4-t">{r.label}</span></span>
      </div>
      <span className="v4-choice-help"><Help r={r} /></span>
      <div className="v4-choice-opts">
        {options.map((o) => (
          <label key={o.value} data-on={o.value === value ? 'true' : undefined}>
            <input type="radio" name={name} value={o.value} checked={o.value === value} disabled={disabled} onChange={() => onPick(o.value)} />
            <span><span className="v4-t">{o.label}</span><span className="v4-s">{o.hint}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function Automation({ seo }: { seo: SeoData }) {
  const { go } = useV4();
  const toast = useToast();
  const { auto } = seo;
  const a = auto.automation;
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState(false);
  const pick = async (patch: AutomationPatch, ok: string) => {
    setBusy(true);
    const err = await auto.setAutomation(patch);
    setBusy(false);
    toast(err ?? ok);
  };
  const r = row('more.automation');
  const pause = row('more.auto.pause');
  return (
    <Screen title={r.label} sub="אתם קובעים מה Pagey מפרסם לבד ומה מחכה לאישור שלכם. כל בחירה נשמרת מיד." backLabel="חזרה לעוד" onBack={() => go({ tab: 'more' })}>
      <div className="v4-stack" data-row="more.automation">
        {a.status === 'loading' && <p className="v4-card v4-pad" role="status" aria-busy="true">טוען…</p>}
        {a.status === 'error' && (
          <div className="v4-card v4-banner" data-tone="warn" role="alert">
            <p>{AUTOMATION.error} {a.error}</p>
            <button type="button" className="v4-btn v4-sec v4-auto" onClick={auto.reload}>ניסיון חוזר</button>
          </div>
        )}
        {a.status === 'ok' && (
          <>
            {!a.data.consentAt && (
              <div className="v4-card v4-banner v4-col" data-tone="info">
                <p>{AUTOMATION.noConsent}</p>
                <button type="button" className="v4-btn v4-sec v4-auto" onClick={() => go({ tab: 'google' })}>{AUTOMATION.toCard}</button>
              </div>
            )}
            {a.data.consentAt && !a.data.live && <div className="v4-card v4-banner" data-tone="info"><p>{AUTOMATION.notLive}</p></div>}
            {a.data.pausedAt && (
              <div className="v4-card v4-banner v4-col" data-tone="warn" role="status" data-row="more.auto.pause">
                <h2><PauseCircle size={22} aria-hidden />{pauseLine(a.data.pausedAt)}</h2>
                <p>הפוסטים והתשובות ממשיכים להתכונן ומחכים לכם.</p>
                <button type="button" className="v4-btn v4-pri v4-auto" disabled={busy} onClick={() => void pick({ paused: false }, 'Pagey חזר לעבודה. מה שמחכה יתפרסם לפי ההגדרות.')}>
                  <PlayCircle size={20} aria-hidden />החזרת Pagey לעבודה
                </button>
              </div>
            )}

            <Choice id="more.auto.posts" options={POSTS_OPTIONS} value={a.data.postsMode} disabled={busy} onPick={(v) => void pick({ postsMode: v }, AUTOMATION.saved)} />
            <Choice id="more.auto.replies" options={REPLIES_OPTIONS} value={a.data.repliesMode} disabled={busy} onPick={(v) => void pick({ repliesMode: v }, AUTOMATION.saved)} />
            <p className="v4-card v4-pad v4-iline"><ShieldCheck size={20} aria-hidden /><span>{AUTOMATION.always}</span></p>

            <Rows label="האתר והכרטיס">
              <Row id="google.website" icon={Globe} onClick={() => setSite(true)} />
              <Row id="google.sitephotos" icon={Images} onClick={() => setSite(true)} />
            </Rows>

            {/* "הפסקה זמנית של Pagey": one switch over everything published by itself */}
            <section className="v4-card v4-pad v4-pause" aria-label={pause.label} data-row="more.auto.pause">
              <button type="button" role="switch" aria-checked={!!a.data.pausedAt} className="v4-switchrow" disabled={busy}
                onClick={() => void pick({ paused: !a.data.pausedAt }, a.data.pausedAt ? 'Pagey חזר לעבודה.' : 'Pagey מושהה. שום דבר לא יתפרסם לבד עד שתחזירו אותו.')}>
                <span className="v4-grow"><span className="v4-t">{pause.label}</span><span className="v4-s">{a.data.pausedAt ? 'מופעלת עכשיו. לחיצה מחזירה את Pagey לעבודה' : pause.desc}</span></span>
                <span className="v4-sw" aria-hidden />
              </button>
              <Help r={pause} />
            </section>
          </>
        )}
      </div>
      <Sheet open={site} title="האתר מ-Pagey והכרטיס בגוגל" onClose={() => setSite(false)}>
        <div className="dv3-skin"><PageLinkSection preview={seo.preview} /></div>
        <p className="v4-sub v4-mt">{row('google.website').help}</p>
      </Sheet>
    </Screen>
  );
}
