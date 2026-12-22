// The site editor's tools (README part 176, actions.md 2.2 "בתוך העורך עצמו"): instead of the icon-only round
// buttons, ONE bar at the bottom with named actions, and a "כלים" sheet that lists every tool by name, with its
// one-line description and, where it costs credits, the cost in words. Every panel a tool opens is a sheet with a
// 44px close button (bottom on a phone, at the side from 640px), so nothing covers another panel or the bar.
//
// The sheet is the dashboard's own sheet (v4 ui.tsx): focus inside, Escape / X / a tap outside close, focus back.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, LayoutDashboard, Loader2, Pencil, Wrench, X, type LucideIcon } from 'lucide-react';
import { Sheet } from '../../dashboard/v4/ui';
import '../../dashboard/v4/v4.css';
import '../../dashboard/v4/sheets/sheets.css';
import './editorTools.css';

export interface EditorTool {
  id: string;
  label: string;
  /** one line: what it does (and what stays) */
  desc: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  /** shown instead of the description while it works */
  busyText?: string | null;
}

/** The bar at the bottom of the editor. Not editing: back to the dashboard and "עריכת האתר". Editing: tools, cancel, save. */
export function EditorBar({ editing, dashboardHref, onEdit, onCancel, onTools, toolsOpen, onSave, saveStatus, editColor, editText }: {
  editing: boolean;
  dashboardHref: string;
  onEdit: () => void;
  onCancel: () => void;
  onTools: () => void;
  toolsOpen: boolean;
  onSave: () => void;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  editColor: string;
  editText: string;
}) {
  return (
    <div data-edit-toolbar className="ed-bar" dir="rtl" lang="he">
      <div className="ed-bar-start">
        <Link to={dashboardHref} className={`ed-btn ed-dark${editing ? ' ed-wide-only' : ''}`} data-back-dashboard>
          <LayoutDashboard size={18} aria-hidden />חזרה לדשבורד
        </Link>
        {editing ? (
          <>
            <button type="button" className="ed-btn ed-tools" onClick={onTools} aria-haspopup="dialog" aria-expanded={toolsOpen} data-tools-open>
              <Wrench size={18} aria-hidden />כלים
            </button>
            <button type="button" className="ed-btn ed-quiet" onClick={onCancel}>
              <X size={18} aria-hidden /><span className="ed-narrow-only">ביטול</span><span className="ed-wide-only">ביטול העריכה</span>
            </button>
          </>
        ) : (
          <button type="button" className="ed-btn" style={{ background: editColor, color: editText }} onClick={onEdit} data-edit-start>
            <Pencil size={18} aria-hidden />עריכת האתר
          </button>
        )}
      </div>
      {editing && (
        <div className="ed-bar-end">
          {saveStatus === 'saved' && <span className="ed-wide-only ed-ok">נשמר</span>}
          {saveStatus === 'error' && <span className="ed-wide-only ed-bad">השמירה לא הצליחה</span>}
          <span className="sr-only" role="status" aria-live="polite">{saveStatus === 'saved' ? 'נשמר' : saveStatus === 'error' ? 'השמירה לא הצליחה' : ''}</span>
          <button type="button" className="ed-btn ed-save" onClick={onSave} disabled={saveStatus === 'saving'} data-save>
            {saveStatus === 'saving' ? <><Loader2 size={18} className="v4-spin" aria-hidden />שומרים…</>
              : saveStatus === 'saved' ? 'נשמר' : saveStatus === 'error' ? 'שמירה שוב' : 'שמירת השינויים'}
          </button>
        </div>
      )}
    </div>
  );
}

/** "כלים": every tool by name, one per row (≥ 56px), with its description line. */
export function ToolsSheet({ open, onClose, tools, note }: { open: boolean; onClose: () => void; tools: EditorTool[]; note?: ReactNode }) {
  return (
    <Sheet open={open} title="כלים" onClose={onClose}>
      <ul className="v4-card v4-rows ed-tools-list" data-tools-sheet>
        {tools.map((t) => (
          <li key={t.id} className="v4-rw" data-tool={t.id}>
            <button type="button" className="v4-rw-main" disabled={t.disabled} onClick={() => { onClose(); t.onClick(); }}>
              <span className="v4-ic" aria-hidden><t.icon size={22} /></span>
              <span className="v4-grow">
                <span className="v4-t">{t.label}</span>
                <span className="v4-s">{t.busyText ?? t.desc}</span>
              </span>
              <span className="v4-chev"><ChevronLeft size={20} aria-hidden /></span>
            </button>
          </li>
        ))}
      </ul>
      {note && <p className="v4-sub v4-mt">{note}</p>}
    </Sheet>
  );
}

/**
 * A panel of one tool (logo, business type, languages, colours): a sheet from the bottom on a phone, a side panel
 * from 640px. Not modal on purpose (the colours change the page behind it live), but Escape and the 44px X close
 * it, focus moves into it, and it never sits over another panel or the bar's save button on a wide screen.
 */
export function EditorPanel({ title, onClose, children, label }: { title: string; onClose: () => void; children: ReactNode; label?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    head.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); if (opener && document.contains(opener)) opener.focus({ preventScroll: true }); };
  }, []);
  return (
    <div ref={box} role="dialog" aria-labelledby={id} aria-label={label} dir="rtl" lang="he" className="ed-panel" data-editor-panel>
      <div className="ed-panel-head">
        <h2 id={id} ref={head} tabIndex={-1}>{title}</h2>
        <button type="button" className="ed-x" aria-label="סגירה" onClick={onClose}><X size={22} aria-hidden /></button>
      </div>
      <div className="ed-panel-body">{children}</div>
    </div>
  );
}

/** The quiet hint after a deep link to a part of the page ("focus=services"): where to tap. */
export function FocusHint({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div role="status" aria-live="polite" className="ed-hint" dir="rtl" lang="he" data-focus-hint>
      <span>{text}</span>
      <button type="button" className="ed-x ed-x-sm" aria-label="סגירת ההסבר" onClick={onClose}><X size={20} aria-hidden /></button>
    </div>
  );
}
