import { useEffect, useRef, useState } from 'react';
import { PRESETS } from '../render/atmosphere.js';
import { LOCATIONS } from '../world/layout.js';
import { fmt } from '../game/race.js';
import { settings } from '../settings.js';
import { account } from '../net/account.js';
import Gimbals from './Gimbals.jsx';
import { TOUCH } from '../input/touch.js';
import { ui, useFrame, useUI } from './store.js';

export function Segments({ label, options, value, onChange, disabled }) {
  return <div className="seg" role="radiogroup" aria-label={label}>
    {options.map(([v, text]) => <button key={v} role="radio" aria-checked={v === value} disabled={disabled} onClick={() => onChange(v)}>{text}</button>)}
  </div>;
}

export function Slider({ label, min, max, step, value, onChange, show = (v) => v }) {
  return <label className="row"><span>{label}</span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} /><output>{show(value)}</output></label>;
}

export function Check({ label, note, value, onChange }) {
  return <label className="row chk"><span>{label}{note && <small>{note}</small>}</span><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /></label>;
}

/** Table cell for a number. Free typing while focused, clamped value saved underneath. */
export function NumberCell({ label, min, max, step, value, onChange }) {
  const [text, setText] = useState(null);
  const edit = (s) => { setText(s); const v = parseFloat(s); if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v))); };
  return <td><input type="number" aria-label={label} min={min} max={max} step={step} value={text ?? value} onChange={(e) => edit(e.target.value)} onBlur={() => setText(null)} /></td>;
}

/** Stick display that follows the live input. */
export function LiveSticks({ size }) {
  const ref = useRef(null);
  useFrame(() => { if (ref.current && ui.app) ref.current.set(ui.app.input.sticks); });
  return <Gimbals ref={ref} size={size} />;
}

/** Picture cards, one per location. The chosen one scrolls into view on small screens. */
export function Places({ current, disabled }) {
  const list = useRef(null);
  useEffect(() => { list.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [current]);
  return <ul className="places" ref={list}>{LOCATIONS.map((l) => <li key={l.id}>
    <button aria-pressed={l.id === current} disabled={disabled} onClick={() => ui.setLocation(l.id)}>
      <img src={`${import.meta.env.BASE_URL}places/${l.id}.webp?v=${__VERSIONS__[`places/${l.id}.webp`]}`} alt="" width="480" height="288" /><b>{l.name}</b>{l.kind === 'race' && <em>{settings.bests[l.id] ? fmt(settings.bests[l.id]) : 'Race'}</em>}
    </button></li>)}</ul>;
}

export const AIRFRAMES = [['interceptor', 'Interceptor'], ['freestyle', 'Freestyle quad'], ['cinewhoop', 'Cinewhoop']];
/** One choice with its name beside it, for the menu. */
export function Pick({ name, children }) { return <div className="pick"><span aria-hidden="true">{name}</span>{children}</div>; }

export function Times({ disabled }) {
  return <Segments label="Light" options={Object.entries(PRESETS).map(([k, p]) => [k, p.name])} value={settings.time} disabled={disabled} onChange={(v) => ui.setTime(v)} />;
}

/** The licences of the town data ask for a credit players can find. It lives on the settings page. */
export function Credits() {
  return <p className="note credit">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>, Microsoft and Google Open Buildings, ESA WorldCover, Terrain Tiles. Contains modified Copernicus Sentinel data 2026</p>;
}

/** Frame shared by the menu screens: a quiet top line, and everything else along the bottom. */
export function Menu({ left, children }) {
  const { input } = useUI().app, pad = input.pad;
  return <><div className="scrim" />
    <header className="top">{left || <b><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2l4 9v7l9 8v3l-9-3-2 4h-4l-2-4-9 3v-3l9-8v-7z" /></svg>Kestrel</b>}<span className="gap" />
      {(pad || !TOUCH) && <button className={'link tx' + (pad ? ' on' : '')} onClick={() => ui.show('radio')}><i />{pad ? input.name : 'Connect transmitter'}</button>}
      {account.me?.admin && <a className="link admin" href="/admin" target="_blank" rel="noreferrer">Admin <span>panel</span></a>}
      <button className="link" onClick={() => ui.openNote()}>Feedback</button>
      <button className="link" onClick={() => ui.show('settings')}>Settings</button>
      <button className="link who" onClick={() => ui.show('account')}>{account.me ? settings.name : 'Sign in'}</button></header>
    <main className="menu">{children}</main></>;
}

const TABS = [['settings', 'General'], ['radio', 'Transmitter'], ['tune', 'Rates and PIDs'], ['help', 'Controls']];
/** Frame shared by the setup pages: one place, four tabs. */
export function Page({ children }) {
  const { name } = useUI();
  return <><div className="veil" /><main className="page"><header><button className="bk" onClick={() => ui.back()}>Back</button><nav aria-label="Settings">{TABS.map(([k, l]) => <button key={k} aria-current={k === name ? 'page' : undefined} onClick={() => ui.show(k)}>{l}</button>)}</nav></header>{children}</main></>;
}
