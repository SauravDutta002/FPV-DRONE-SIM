import { useRef } from 'react';
import { FUNCS } from '../../input/input.js';
import { Check, LiveSticks, Page, Segments, Slider } from '../parts.jsx';
import { ui, useFrame, useUI } from '../store.js';

function Connect() {
  return <Page title="Transmitter"><div className="cols">
    <section><h3>Connect it</h3><ol className="steps">
      <li>Turn the transmitter on and plug it in by USB. A phone needs a USB OTG adapter, and works best with Chrome on Android.</li>
      <li>When the radio asks, choose <b>USB Joystick (HID)</b>. This works on EdgeTX, OpenTX and most radios with a simulator mode.</li>
      <li>Click this page, then move both sticks. The browser stays blind to controllers until something moves.</li>
    </ol><p className="note wait">Waiting for a controller</p></section>
    <section><h3>Not showing up?</h3><p className="note">Use a data cable, since charge-only cables look identical. Close other simulators. On EdgeTX, check System, Hardware, USB mode. Chrome and Edge have the best support. Wireless works too, through a USB receiver that acts as a joystick.</p></section>
  </div></Page>;
}

function Channels({ input }) {
  const bars = useRef([]);
  useFrame(() => { const p = input.pad; if (p) bars.current.forEach((b, i) => { if (b) b.style.transform = `translateX(${(p.axes[i] ?? 0) * 50}%)`; }); });
  return <div className="chs">{[...input.pad.axes].map((_, k) => <div key={k}>
    <span>{k + 1}<em>{FUNCS.filter((f) => input.cfg.axes[f].index === k).join(' ')}</em></span><i><b ref={(e) => { bars.current[k] = e; }} /></i>
  </div>)}</div>;
}

function WizardDialog({ wiz }) {
  return <div className="wiz" role="dialog" aria-modal="true" aria-label={wiz.assign ? 'Assign a switch' : 'Calibration'}><div>
    <h3 aria-live="polite">{wiz.title}</h3><p>{wiz.text}</p><LiveSticks size="lg" />
    <div className="cta">{wiz.button && <button className="go" autoFocus disabled={!wiz.ready} onClick={() => wiz.next()}>Next</button>}<button autoFocus={!wiz.button} onClick={() => ui.closeWizard()}>Cancel</button></div>
  </div></div>;
}

const where = (s) => (!s ? 'Not set' : `${s.kind === 'button' ? 'Button' : 'Channel'} ${s.index + 1}`);

export default function Radio() {
  const { app: { input }, wiz } = useUI(), { pad, cfg } = input;
  if (!pad) return <Connect />;
  const pads = input.list();
  return <Page title="Transmitter"><div className="cols">
    <section>
      <h3>{input.name}</h3>
      {pads.length > 1 && <Segments label="Controller" options={pads.map((p) => [p.index, p.id.split('(')[0]])} value={pad.index} onChange={(i) => input.use(i)} />}
      <LiveSticks size="lg" />
      <p className="note">Left stick: throttle and yaw. Right stick: pitch and roll. If these don't match your hands, calibrate.</p>
      <button className="go" onClick={() => ui.wizard()}>Calibrate</button> <button onClick={() => ui.resetRadio()}>Restore defaults</button>
    </section>
    <section>
      <h3>Channels</h3><Channels input={input} />
      <h3>Switches</h3>
      <table className="sw"><tbody>{[['arm', 'Arm'], ['mode', 'Flight mode'], ['reset', 'Reset to pad']].map(([f, label]) => <tr key={f}>
        <th>{label}</th><td>{where(cfg[f])}</td><td><button aria-label={`Assign ${label}`} onClick={() => ui.wizard(f)}>Assign</button>{cfg[f] && <button aria-label={`Clear ${label}`} onClick={() => ui.setRadio({ [f]: null })}>Clear</button>}</td></tr>)}</tbody></table>
      <p className="note">With no arm switch, the quad arms when the throttle is low.</p>
      <Slider label="Deadband" min={0} max={0.15} step={0.005} value={cfg.deadband} show={(v) => (v * 100).toFixed(1) + '%'} onChange={(deadband) => ui.setRadio({ deadband })} />
      <Check label="Throttle springs back to centre" note="For console controllers" value={cfg.springThrottle} onChange={(springThrottle) => ui.setRadio({ springThrottle })} />
    </section>
  </div>{wiz && <WizardDialog wiz={wiz} />}</Page>;
}
