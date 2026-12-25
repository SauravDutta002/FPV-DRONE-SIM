import { useRef, useState } from 'react';
import { PRESETS } from '../render/atmosphere.js';
import { LOCATIONS } from '../world/layout.js';
import { fmt } from '../game/race.js';
import { settings } from '../settings.js';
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

export function Nav() {
  return <nav>{[['radio', 'Transmitter'], ['tune', 'Rates and PIDs'], ['settings', 'Settings'], ['help', 'Controls']].map(([k, l]) => <button key={k} onClick={() => ui.show(k)}>{l}</button>)}</nav>;
}

export function Places({ current, disabled }) {
  return <ul className="places">{LOCATIONS.map((l) => <li key={l.id}>
    <button aria-pressed={l.id === current} disabled={disabled} onClick={() => ui.setLocation(l.id)}>
      <b>{l.name}</b><em>{l.kind !== 'race' ? 'Free flight' : settings.bests[l.id] ? fmt(settings.bests[l.id]) : 'Race'}</em><span>{l.blurb}</span>
    </button></li>)}</ul>;
}

export function Times({ disabled }) {
  return <Segments label="Time of day" options={Object.entries(PRESETS).map(([k, p]) => [k, p.name])} value={settings.time} disabled={disabled} onChange={(v) => ui.setTime(v)} />;
}

export function RadioCard() {
  const { input } = useUI().app, pad = input.pad;
  return <aside className="radio"><LiveSticks /><div>
    <b>{pad ? input.name : TOUCH ? 'On-screen sticks' : 'No transmitter yet'}</b>
    <p>{!pad ? TOUCH ? 'Or connect a transmitter by USB cable and adapter.' : 'Plug your transmitter in by USB, choose Joystick mode on its screen, then move a stick.' : input.cfg.calibrated ? 'Calibrated and ready.' : 'Using the standard AETR channel order. Calibrate to be sure.'}</p>
    <button onClick={() => ui.show('radio')}>{pad ? 'Set up channels' : 'How to connect'}</button>
  </div></aside>;
}

/** The licences of the town data ask for credit wherever the maps are shown. */
export function Credits({ location }) {
  if (LOCATIONS.find((l) => l.id === location)?.map === 'valley') return null;
  return <p className="credit">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>, Microsoft building footprints, ESA WorldCover, Terrain Tiles</p>;
}

/** Frame shared by the menu screens: nav, left column, transmitter card. */
export function Menu({ children }) {
  return <><div className="scrim" /><Nav /><main className="home">{children}</main><RadioCard /></>;
}

/** Frame shared by the setup pages. */
export function Page({ title, children }) {
  return <><div className="veil" /><main className="page"><header><button className="bk" onClick={() => ui.back()}>Back</button><h2>{title}</h2></header>{children}</main></>;
}
