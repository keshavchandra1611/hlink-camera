import { useState } from 'react';
import { LiveVideoTab } from './LiveVideoTab';
import { SnapshotTab } from './SnapshotTab';
import { GridTab } from './GridTab';

type Tab = 'video' | 'pictures' | 'grid';
const TABS: Array<{ id: Tab; text: string }> = [
  { id: 'video', text: 'Live video' },
  { id: 'pictures', text: 'Pictures' },
  { id: 'grid', text: 'Grid' },
];

/** Both tabs stay mounted, so a running live view or picture loop is not cut off when you switch tabs. */
export function LivePanel() {
  const [tab, setTab] = useState<Tab>('video');
  return (
    <section id="panel-live">
      <h2>4. Live view</h2>
      <p className="muted">Watch the camera stream, capture a still picture every 3 seconds, or see a grid of all cameras.</p>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`tab${tab === t.id ? ' active' : ''}`} onClick={() => setTab(t.id)}>{t.text}</button>
        ))}
      </div>
      <div className="live-tab" hidden={tab !== 'video'}><LiveVideoTab /></div>
      <div className="live-tab" hidden={tab !== 'pictures'}><SnapshotTab /></div>
      <div className="live-tab" hidden={tab !== 'grid'}><GridTab /></div>
    </section>
  );
}
