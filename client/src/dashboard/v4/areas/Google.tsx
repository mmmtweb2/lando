import { useEffect, useState, type ReactElement } from 'react';
import {
  CalendarClock, Camera, Clock, ExternalLink, FileText, Gauge, Globe, Images, Info, Link2Off, List, MapPin, Megaphone, NotebookPen, Phone, PlugZap,
  RefreshCw, Shapes, Sparkles, Tags, Plus,
} from 'lucide-react';
import GbpCard from '../../../components/GbpCard';
import BusinessAuditCard from '../../../components/BusinessAuditCard';
import PromoteScreen from '../../shell/PromoteScreen';
import BusinessCardScreen from '../../v3/autopilot/BusinessCardScreen';
import ListingsScreen from '../../v3/autopilot/ListingsScreen';
import { PageLinkSection } from '../../v3/autopilot/PageLinkSection';
import { SecondaryCategories } from '../../v3/autopilot/SecondaryCategories';
import { useGbpProfile } from '../../v3/autopilot/useGbpProfile';
import { isApproved } from '../../v3/autopilot/mode';
import { hoursLines, relTime } from '../../v3/autopilot/format';
import { STATUS_LABEL } from '../../v3/autopilot/profileCopy';
import type { FieldKey, FieldStatus } from '../../v3/autopilot/profileTypes';
import { authFetch } from '../../../lib/api';
import { Notice } from '../../v3/autopilot/bits';
import { useV4 } from '../DashboardV4';
import { row, shows } from '../ia';
import { Group, MoreOptions, Row, Rows, Screen, Sheet, useToast, type Tone } from '../ui';
import { GoogleFields, GooglePhotos, PostDetails, PostSheet } from '../parts';

const TONE: Record<FieldStatus, Tone> = { live: 'ok', pending: 'info', google_changed: 'warn', local_only: 'info' };
type SheetId = 'hours' | 'phone' | 'services' | 'areas' | 'description' | 'photos' | 'posts' | 'attributes' | 'categories' | 'basics' | 'newpost' | 'postdetails' | 'pagelink' | `changed:${FieldKey}` | null;

/** The pages-only account: what the promotion product is, as three rows (actions.md 2.3). */
function Offer() {
  const { go, route, member } = useV4();
  const [drafts, setDrafts] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    authFetch('/api/seo/businesses').then((r) => (r.ok ? r.json() : { businesses: [] }))
      .then((b: { businesses?: { id: string; name: string; google_place_id?: string | null; landing_page_id?: string | null }[] }) => {
        if (live) setDrafts((b.businesses ?? []).filter((x) => x.google_place_id && !x.landing_page_id).map((x) => ({ id: x.id, name: x.name })));
      }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (route.screen === 'promote') {
    return <Screen title={row('google.offer.what').label} sub={row('google.offer.what').desc} backLabel="חזרה לגוגל" onBack={() => go({ tab: 'google' })}><div className="v4-legacy"><PromoteScreen /></div></Screen>;
  }
  return (
    <>
      <p className="v4-sub">הקידום בגוגל הוא מוצר נפרד, במנוי חודשי. האתר שלכם נשאר כמו שהוא.</p>
      <Rows>
        <Row id="google.offer.what" icon={Megaphone} onClick={() => go({ tab: 'google', screen: 'promote' })} />
        <Row id="google.offer.audit" icon={Gauge} href="/audit" external />
        {!member && (drafts.length
          ? drafts.map((d) => <Row key={d.id} id="google.offer.draft" icon={Sparkles} href={`/create?from=google&business=${encodeURIComponent(d.id)}`} desc={`${d.name}: ${row('google.offer.draft').desc}`} />)
          : <Row id="google.offer.draft" icon={Sparkles} href="/create" desc="אחרי בדיקה חינמית של הכרטיס, Pagey ממלא את הפרטים מגוגל. אתם בודקים" />)}
      </Rows>
    </>
  );
}

/** GX-12: one account works for one business; say it where the connection is chosen. */
function OneBusinessNote() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    authFetch('/api/seo/businesses').then((r) => (r.ok ? r.json() : { businesses: [] }))
      .then((b: { businesses?: unknown[] }) => { if (live) setN((b.businesses ?? []).length); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (n < 2) return null;
  return (
    <Notice kind="info">
      <strong>חשבון אחד = עסק אחד.</strong> הפוסטים, התשובות לביקורות והאתר עובדים לעסק שמחובר כאן. לעסק נוסף פותחים חשבון נפרד במייל אחר, ומוסיפים אתכם אליו ב"עוד › צוות".
    </Notice>
  );
}

export default function GoogleArea() {
  const ctx = useV4();
  const { seo, member, go, route, site, product } = ctx;
  const toast = useToast();
  const [sheet, setSheet] = useState<SheetId>(null);
  const approved = !!seo && isApproved(seo.auto);
  const state = useGbpProfile(seo?.preview ?? false, approved);

  if (product === 'pages' || !seo) return <Offer />;
  const { auto } = seo;
  const back = { backLabel: 'חזרה לגוגל', onBack: () => go({ tab: 'google' }) };

  // ── screens inside the area (the existing screens, reached from their rows) ──
  if (route.screen === 'connection') {
    const r = row('google.connection');
    return (
      <Screen title={r.label} sub={r.desc} {...back}>
        <div className="v4-legacy v4-stack" data-row="google.connection">
          <OneBusinessNote />
          {member ? <p className="v4-lead">החיבור לגוגל נשאר אצל בעלי החשבון.</p> : <GbpCard onChosen={(c) => {
            auto.reload();
            // GX-13: another listing after the approval: its details wait for approval again before anything is published
            if (c.needsApproval) { toast('הכרטיס הוחלף. עברו על הפרטים ואשרו שוב, ואז אמשיך לפרסם.'); go({ tab: 'google', screen: 'approve' }); }
          }} />}
          <p className="v4-sub">{r.help}</p>
        </div>
      </Screen>
    );
  }
  if (route.screen === 'competitors') {
    return <Screen title={row('google.competitors').label} sub={row('google.competitors').desc} {...back}><div className="v4-legacy" data-row="google.competitors"><BusinessAuditCard connectedView /></div></Screen>;
  }
  if (route.screen === 'listings') {
    return <Screen title={row('google.listings').label} sub={row('google.listings').desc} {...back}><div className="dv2 dv3 dv4 v4-legacy" data-row="google.listings"><ListingsScreen preview={seo.preview} onBusiness={() => go({ tab: 'google' })} /></div></Screen>;
  }
  if (route.screen === 'approve') {
    return (
      <Screen title={row('google.ctx.approve').label} sub={row('google.ctx.approve').desc} {...back}>
        <div className="dv2 dv3 dv4 v4-legacy" data-row="google.ctx.approve">
          <BusinessCardScreen auto={auto} bare onSettings={() => go({ tab: 'more', screen: 'automation' })} onProfile={() => go({ tab: 'google', screen: 'connection' })} pageSlug={site?.slug ?? null} />
        </div>
      </Screen>
    );
  }

  const lost = !!auto.gbp && auto.gbp.enabled && (auto.gbp.needsReconnect || !auto.gbp.connected);
  const p = state.profile.status === 'ok' ? state.profile.data : null;
  const f = <K extends FieldKey>(k: K) => p?.fields[k] ?? null;
  const pill = (k: FieldKey, empty: boolean) => {
    const x = f(k);
    if (!x) return null;
    if (empty && x.status !== 'google_changed') return { tone: 'warn' as Tone, text: 'להשלים' };
    return { tone: TONE[x.status], text: STATUS_LABEL[x.status] };
  };
  const hours = (f('hours')?.ours ?? []) as Parameters<typeof hoursLines>[0];
  const hoursText = hoursLines(hours).slice(0, 2).map((l) => `${l.days} ${l.spans}`).join(' · ');
  const special = (f('specialHours')?.ours ?? []) as unknown[];
  const phones = (f('phone')?.ours ?? []) as string[];
  const services = (f('services')?.ours ?? []) as { name: string }[];
  const area = (f('serviceArea')?.ours ?? { places: [] }) as { places: string[] };
  const desc = (f('description')?.ours ?? '') as string;
  const photos = state.photos.status === 'ok' ? state.photos.data : null;
  const posts = auto.posts.status === 'ok' ? auto.posts.data : [];
  const next = posts.find((x) => x.status === 'scheduled');
  const nextWhen = next?.expectedAt ?? next?.publishAfter ?? null;
  const changed = p ? (Object.keys(p.fields) as FieldKey[]).filter((k) => p.fields[k]?.status === 'google_changed') : [];
  const show = (id: string) => shows(row(id), 'seo', member);
  const fieldSheet = (_title: string, fields: FieldKey[], extra?: ReactElement) => (
    <><GoogleFields state={state} fields={fields} pageSlug={site?.slug ?? null} />{extra}</>
  );
  const titleOf: Record<string, string> = { hours: 'שעות פתיחה וחגים', phone: 'טלפון', services: 'שירותים', areas: 'אזורי שירות', description: 'תיאור העסק', attributes: 'מה יש אצלכם' };

  return (
    <div className="v4-google v4-narrow">
      {/* the head: the listing, checked when, and a way to see it on Google */}
      <div className="v4-card v4-ghead" data-row="google.header">
        <span className="v4-grow">
          <span className="v4-t">הכרטיס בגוגל · {lost ? 'צריך חיבור' : auto.gbp?.failed ? 'לא נבדק' : 'תקין'}</span>
          <span className="v4-s">{p?.checkedAt ? `נבדק ${relTime(p.checkedAt)}` : 'גוגל לפעמים בודקת שינוי עד כמה ימים לפני שהוא מופיע'}</span>
        </span>
        {p?.metadata.mapsUri && <a className="v4-btn v4-sec v4-sm" href={p.metadata.mapsUri} target="_blank" rel="noopener noreferrer">{row('google.header').label}<ExternalLink size={18} aria-hidden /><span className="sr-only"> (נפתח בלשונית חדשה)</span></a>}
      </div>

      <div className="v4-ctx">
        {lost && show('google.ctx.reconnect') && <Rows><Row id="google.ctx.reconnect" icon={Link2Off} strong onClick={() => go({ tab: 'google', screen: 'connection' })} /></Rows>}
        {lost && member && <Notice kind="info">החיבור לכרטיס בגוגל נותק. רק בעלי החשבון יכולים לחבר אותו מחדש.</Notice>}
        {!approved && (
          <Rows><Row id="google.ctx.approve" icon={NotebookPen} strong onClick={() => go({ tab: 'google', screen: 'approve' })} /></Rows>
        )}
        {changed.length > 0 && (
          <Rows>
            {changed.map((k) => (
              <Row key={k} id="google.ctx.changed" icon={RefreshCw} strong label={`${titleOf[k] ?? k} שונה בגוגל`} onClick={() => setSheet(`changed:${k}`)} />
            ))}
          </Rows>
        )}
        {p && !p.syncEnabled && (
          <div className="v4-card v4-banner" data-tone="info" data-row="google.ctx.syncoff"><Info size={20} aria-hidden /><p><strong>{row('google.ctx.syncoff').label}.</strong> {row('google.ctx.syncoff').desc}.</p></div>
        )}
      </div>

      {approved && (
        <>
          <Rows label="מה מופיע בכרטיס">
            <Row id="google.hours" icon={Clock} onClick={() => setSheet('hours')} value={hoursText || undefined} desc={special.length ? `${row('google.hours').desc} · ${special.length} ימים מיוחדים` : undefined} pill={pill('hours', !hours.length)} />
            <Row id="google.phone" icon={Phone} onClick={() => setSheet('phone')} value={phones[0] ? <bdi dir="ltr">{phones[0]}</bdi> : undefined} pill={pill('phone', !phones.length)} />
            <Row id="google.services" icon={List} onClick={() => setSheet('services')} value={services.length ? `${services.length} שירותים` : undefined} pill={pill('services', !services.length)} />
            <Row id="google.areas" icon={MapPin} onClick={() => setSheet('areas')} value={area.places.length ? `${area.places.slice(0, 2).join(', ')}${area.places.length > 2 ? ` +${area.places.length - 2}` : ''}` : undefined} pill={pill('serviceArea', !area.places.length)} />
            <Row id="google.description" icon={FileText} onClick={() => setSheet('description')} value={desc ? `${desc.slice(0, 44)}${desc.length > 44 ? '…' : ''}` : undefined} pill={pill('description', !desc)} />
            <Row id="google.photos" icon={Camera} onClick={() => setSheet('photos')} value={photos ? `${photos.length} תמונות${photos.length < 10 ? ' · כדאי להגיע ל-10' : ''}` : undefined} pill={photos && photos.length < 4 ? { tone: 'warn', text: 'להשלים' } : null} />
            <Row id="google.posts" icon={CalendarClock} onClick={() => setSheet('posts')}
              value={next ? `יתפרסם ${nextWhen ? new Date(nextWhen).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' }) : 'בקרוב'}` : 'אין כרגע פוסט שמחכה'} />
          </Rows>

          <MoreOptions>
            <Group title="עוד בכרטיס">
              <Row id="google.attributes" icon={Tags} onClick={() => setSheet('attributes')} />
              <Row id="google.categories" icon={Shapes} onClick={() => setSheet('categories')} />
              <Row id="google.basics" icon={Info} onClick={() => setSheet('basics')} />
              <Row id="google.newpost" icon={Plus} onClick={() => setSheet('newpost')} />
              <Row id="google.postdetails" icon={NotebookPen} onClick={() => setSheet('postdetails')} />
            </Group>
            <Group title="האתר והכרטיס">
              <Row id="google.website" icon={Globe} onClick={() => setSheet('pagelink')} />
              <Row id="google.sitephotos" icon={Images} onClick={() => setSheet('pagelink')} />
            </Group>
            <Group title="מעבר לגוגל">
              <Row id="google.listings" icon={MapPin} onClick={() => go({ tab: 'google', screen: 'listings' })} />
              <Row id="google.competitors" icon={Gauge} onClick={() => go({ tab: 'google', screen: 'competitors' })} />
            </Group>
            <Group title="החיבור">
              <Row id="google.resync" icon={RefreshCw} disabled={auto.syncing} onClick={async () => { const e = await auto.sync(); toast(e ?? 'קראתי את הפרטים מגוגל מחדש.'); state.reload(); }} />
              <Row id="google.connection" icon={PlugZap} onClick={() => go({ tab: 'google', screen: 'connection' })} />
            </Group>
          </MoreOptions>
        </>
      )}
      {!approved && (
        <Rows>
          <Row id="google.connection" icon={PlugZap} onClick={() => go({ tab: 'google', screen: 'connection' })} />
          <Row id="google.competitors" icon={Gauge} onClick={() => go({ tab: 'google', screen: 'competitors' })} />
        </Rows>
      )}

      {/* sheets: one question, one "שמירה" each (the earlier screen's editors) */}
      <Sheet open={sheet === 'hours'} title={titleOf.hours} onClose={() => setSheet(null)}>{fieldSheet(titleOf.hours, ['hours', 'specialHours'])}</Sheet>
      <Sheet open={sheet === 'phone'} title={titleOf.phone} onClose={() => setSheet(null)}>
        {fieldSheet(titleOf.phone, ['phone'], site ? <p className="v4-sub v4-mt">מספר הוואטסאפ באתר: <a href={`/p/${encodeURIComponent(site.slug)}?edit=1&focus=contact`}>פרטי הקשר באתר</a>.</p> : undefined)}
      </Sheet>
      <Sheet open={sheet === 'services'} title={titleOf.services} onClose={() => setSheet(null)}>{fieldSheet(titleOf.services, ['services'])}</Sheet>
      <Sheet open={sheet === 'areas'} title={titleOf.areas} onClose={() => setSheet(null)}>{fieldSheet(titleOf.areas, ['serviceArea'])}</Sheet>
      <Sheet open={sheet === 'description'} title={titleOf.description} onClose={() => setSheet(null)}>{fieldSheet(titleOf.description, ['description'])}</Sheet>
      <Sheet open={sheet === 'attributes'} title={titleOf.attributes} onClose={() => setSheet(null)}>{fieldSheet(titleOf.attributes, ['attributes'])}</Sheet>
      {changed.map((k) => (
        <Sheet key={k} open={sheet === `changed:${k}`} title={`${titleOf[k] ?? k}: שונה בגוגל`} onClose={() => setSheet(null)}>{fieldSheet(titleOf[k] ?? k, [k])}</Sheet>
      ))}
      <Sheet open={sheet === 'photos'} title="תמונות בכרטיס" onClose={() => setSheet(null)}><GooglePhotos state={state} pageSlug={site?.slug ?? null} /></Sheet>
      <Sheet open={sheet === 'posts'} title="פוסטים" onClose={() => setSheet(null)}><PostSheet seo={seo} lead={row('google.posts').desc + '.'} /></Sheet>
      <Sheet open={sheet === 'newpost'} title={row('google.newpost').label} onClose={() => setSheet(null)}>
        <PostSheet seo={seo} history={false} lead='יש מבצע או חדשה? פתחו את "עריכת הפוסט" בפוסט הבא, כתבו מה חדש ושמרו. הוא יתפרסם בזמן שלו, או מיד ב"פרסום הפוסט עכשיו".' />
      </Sheet>
      <Sheet open={sheet === 'postdetails'} title={row('google.postdetails').label} onClose={() => setSheet(null)}><PostDetails seo={seo} /></Sheet>
      <Sheet open={sheet === 'categories'} title={row('google.categories').label} onClose={() => setSheet(null)}>
        <div className="dv3-skin"><SecondaryCategories preview={seo.preview} /></div>
      </Sheet>
      <Sheet open={sheet === 'pagelink'} title="האתר מ-Pagey והכרטיס בגוגל" onClose={() => setSheet(null)}>
        <div className="dv3-skin"><PageLinkSection preview={seo.preview} /></div>
        <p className="v4-sub v4-mt">{row('google.website').help}</p>
        {!site && <p className="v4-lead">עוד אין לכם אתר מ-Pagey. אחרי שתיצרו אותו באזור "האתר שלי", תבחרו כאן איך הוא מופיע בגוגל.</p>}
      </Sheet>
      <Sheet open={sheet === 'basics'} title={row('google.basics').label} onClose={() => setSheet(null)}>
        <p className="v4-lead">{row('google.basics').help}</p>
        <ol className="v4-list">
          <li><span>נכנסים לחשבון הגוגל שמנהל את העסק, ומחפשים בגוגל את שם העסק.</span></li>
          <li><span>בכרטיס שמופיע לוחצים "עריכת פרופיל", ומשנים את השם, הכתובת או הקטגוריה הראשית.</span></li>
          <li><span>אחרי שגוגל מאשרת, חוזרים לכאן ולוחצים "קריאת הפרטים מגוגל מחדש".</span></li>
        </ol>
        {p?.metadata.mapsUri && <a className="v4-btn v4-sec" href={p.metadata.mapsUri} target="_blank" rel="noopener noreferrer">צפייה בכרטיס בגוגל<ExternalLink size={18} aria-hidden /><span className="sr-only"> (נפתח בלשונית חדשה)</span></a>}
      </Sheet>
    </div>
  );
}
