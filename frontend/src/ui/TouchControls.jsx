import { useEffect, useRef } from 'react';
import { TOUCH, stick } from '../input/touch.js';
import { ui, useUI } from './store.js';

const RADIUS = 64;

/** One thumb stick. It centres under the thumb wherever it lands in its half of the screen, and springs back on release. */
function Stick({ side, onMove }) {
  const base = useRef(null), knob = useRef(null), at = useRef(null);
  const draw = (x, y) => { const l = Math.hypot(x, y), k = l > RADIUS ? RADIUS / l : 1; knob.current.style.transform = `translate(${x * k}px,${y * k}px)`; };
  const end = (e) => { if (at.current?.id !== e.pointerId) return; at.current = null; draw(0, 0); base.current.style.transform = ''; base.current.classList.remove('on'); onMove(0, 0); };
  const down = (e) => {
    if (at.current) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    const b = base.current, r = b.getBoundingClientRect(), z = e.currentTarget.getBoundingClientRect(), fit = (v, lo, hi) => Math.min(Math.max(v, lo + RADIUS + 14), hi - RADIUS - 14), x = fit(e.clientX, z.left, z.right), y = fit(e.clientY, z.top, z.bottom);
    b.style.transform = `translate(${x - r.left - r.width / 2}px,${y - r.top - r.height / 2}px)`; b.classList.add('on'); at.current = { id: e.pointerId, x, y }; move(e);
  };
  const move = (e) => { const c = at.current; if (c?.id !== e.pointerId) return; const x = e.clientX - c.x, y = e.clientY - c.y; draw(x, y); onMove(...stick(x, y, RADIUS)); };
  return <div className={'zone ' + side} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onContextMenu={(e) => e.preventDefault()}>
    <div className="pad" ref={base}><svg viewBox="-50 -50 100 100" aria-hidden="true"><path d="M-6-37L0-43L6-37M-6 37L0 43L6 37M-37-6L-43 0L-37 6M37-6L43 0L37 6" /></svg><i ref={knob} /></div>
    <span>{side === 'left' ? 'Up, down, turn' : 'Move'}</span>
  </div>;
}

const ICON = { pause: 'M8 5v14M16 5v14', camera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 10a3.4 3.4 0 100 6.8a3.4 3.4 0 100-6.8', reset: 'M5 5v5h5M5.5 10A7.5 7.5 0 1112 19.5' };
const Tool = ({ icon, label, onClick }) => <button aria-label={label} onClick={onClick}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICON[icon]} /></svg></button>;

/** On-screen transmitter: throttle and yaw on the left, pitch and roll on the right. Hidden while a real controller is connected. */
export default function TouchControls() {
  const { app } = useUI(), show = TOUCH && app?.state === 'fly' && !app.busy && !app.input.pad;
  useEffect(() => { const t = app?.input.touch; return () => { if (t) Object.assign(t, { throttle: 0, yaw: 0, pitch: 0, roll: 0 }); }; }, [app, show]);
  if (!show) return null;
  const t = app.input.touch;
  return <div id="touch">
    <Stick side="left" onMove={(x, y) => { t.yaw = x; t.throttle = y; }} />
    <Stick side="right" onMove={(x, y) => { t.roll = x; t.pitch = y; }} />
    <div className="tools">
      <Tool icon="pause" label="Pause" onClick={() => app.pause()} />
      <Tool icon="camera" label="Change camera" onClick={() => app.nextCamera()} />
      <button aria-label="Change flight mode" onClick={() => { app.nextMode(); ui.touch(); }}>{{ angle: 'Angle', horizon: 'Horizon', acro: 'Acro' }[app.mode]}</button>
      <Tool icon="reset" label="Back to the pad" onClick={() => app.reset()} />
    </div>
    <div className="turn"><svg viewBox="0 0 48 48" aria-hidden="true"><rect x="15" y="5" width="18" height="34" rx="3" /><path d="M5 34a20 20 0 0010 10M5 44v-10h10" /></svg><b>Turn your phone sideways</b><p>If nothing happens, switch off rotation lock.</p></div>
  </div>;
}
