import { useEffect, useRef } from 'react';
import { rateCurve } from '../../physics/fc.js';
import { settings } from '../../settings.js';
import { NumberCell, Page, Segments } from '../parts.jsx';
import { ui, useUI } from '../store.js';

const AXES = [['roll', '#ff6a2b', []], ['pitch', '#4cc3ff', [8, 5]], ['yaw', '#ffd23f', [2, 4]]];
const COLUMNS = {
  actual: [['Centre', 10, 400, 5], ['Max rate', 100, 1600, 10], ['Expo', 0, 1, 0.01]],
  betaflight: [['RC rate', 0.1, 2.5, 0.01], ['Super rate', 0, 0.95, 0.01], ['Expo', 0, 1, 0.01]],
};
const rate = (axis, x) => { const R = settings.rates; return rateCurve(R.type, R[R.type][axis], x); };

function draw(c) {
  const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1; c.width = w * d; c.height = h * d;
  const g = c.getContext('2d'); g.scale(d, d);
  const top = Math.max(200, Math.ceil(Math.max(...AXES.map(([a]) => rate(a, 1))) / 200) * 200), L = 40, B = 20, y = (v) => 8 + (h - B - 8) * (1 - v / top);
  g.font = '11px "B612 Mono"'; g.fillStyle = '#9fb0a9'; g.strokeStyle = 'rgba(242,237,225,.14)';
  for (let i = 0; i <= 4; i++) { const v = top * i / 4; g.beginPath(); g.moveTo(L, y(v)); g.lineTo(w, y(v)); g.stroke(); g.fillText(String(Math.round(v)), 0, y(v) + 4); }
  g.fillText('stick centre', L, h - 3); g.textAlign = 'right'; g.fillText('full stick', w, h - 3); g.lineWidth = 2;
  for (const [a, colour, dash] of AXES.toReversed()) { g.strokeStyle = colour; g.setLineDash(dash); g.beginPath(); for (let k = 0; k <= 60; k++) g.lineTo(L + (w - L) * k / 60, y(rate(a, k / 60))); g.stroke(); }
}

function Curve() {
  const ref = useRef(null);
  useEffect(() => draw(ref.current));
  return <canvas id="curve" ref={ref} role="img" aria-label="Turn rate against stick position" />;
}

export default function Tune() {
  const { app } = useUI(), type = settings.rates.type, columns = COLUMNS[type];
  return <Page title="Rates and PIDs"><div className="cols">
    <section>
      <h3>Rates</h3>
      <Segments label="Rate type" options={[['betaflight', 'Betaflight'], ['actual', 'Actual']]} value={type} onChange={(v) => ui.setRateType(v)} />
      <table className="num"><thead><tr><th />{columns.map(([c]) => <th key={c}>{c}</th>)}<th>deg/s</th></tr></thead>
        <tbody>{AXES.map(([a, colour]) => <tr key={a}><th>{a}</th>
          {columns.map(([c, min, max, step], i) => <NumberCell key={type + i} label={`${a} ${c}`} min={min} max={max} step={step} value={settings.rates[type][a][i]} onChange={(v) => ui.setRate(a, i, v)} />)}
          <td className="max" style={{ color: colour }}>{rate(a, 1).toFixed(0)}</td></tr>)}</tbody></table>
      <Curve />
    </section>
    <section>
      <h3>PIDs</h3>
      <p className="note">Same scale as Betaflight, so you can type in the numbers from your own quad.</p>
      <table className="num"><thead><tr><th />{['P', 'I', 'D', 'FF'].map((t) => <th key={t}>{t}</th>)}</tr></thead>
        <tbody>{AXES.map(([a]) => <tr key={a}><th>{a}</th>{['P', 'I', 'D', 'FF'].map((t, i) => <NumberCell key={t} label={`${a} ${t}`} min={0} max={250} step={1} value={settings.pids[a][i]} onChange={(v) => ui.setPid(a, i, v)} />)}</tr>)}</tbody></table>
      <button onClick={() => ui.resetTune()}>Restore defaults</button>
      <h3>Flight mode</h3>
      <Segments label="Flight mode" options={[['angle', 'Angle'], ['horizon', 'Horizon'], ['acro', 'Acro']]} value={app.mode} onChange={(v) => ui.setMode(v)} />
      <p className="note">For your {app.radio ? 'transmitter' : 'keyboard'}. A mode switch on your radio overrides this.</p>
    </section>
  </div></Page>;
}
