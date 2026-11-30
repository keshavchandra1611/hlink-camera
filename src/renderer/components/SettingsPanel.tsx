import { useState } from 'react';
import { VideoTab } from './VideoTab';
import { ImageTab } from './ImageTab';
import { DetectionTab } from './DetectionTab';
import { TimeTab } from './TimeTab';
import { AccountTab } from './AccountTab';

type Tab = 'video' | 'image' | 'detect' | 'time' | 'account';
const TABS: Array<{ id: Tab; text: string }> = [
  { id: 'video', text: 'Video' },
  { id: 'image', text: 'Image' },
  { id: 'detect', text: 'Detection' },
  { id: 'time', text: 'Time' },
  { id: 'account', text: 'Password' },
];

/** Camera settings: five tabs. All stay mounted so edits are kept when you switch tabs. */
export function SettingsPanel() {
  const [tab, setTab] = useState<Tab>('video');
  return (
    <section id="panel-settings">
      <h2>5. Camera settings</h2>
      <p className="muted">Read from and written to the camera. Nothing is changed until you click Apply.</p>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`tab${tab === t.id ? ' active' : ''}`} onClick={() => setTab(t.id)}>{t.text}</button>
        ))}
      </div>
      <div className="tab-body" hidden={tab !== 'video'}><VideoTab /></div>
      <div className="tab-body" hidden={tab !== 'image'}><ImageTab /></div>
      <div className="tab-body" hidden={tab !== 'detect'}><DetectionTab /></div>
      <div className="tab-body" hidden={tab !== 'time'}><TimeTab /></div>
      <div className="tab-body" hidden={tab !== 'account'}><AccountTab /></div>
    </section>
  );
}
