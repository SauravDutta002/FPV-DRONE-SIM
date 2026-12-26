import { settings } from '../../settings.js';
import { PATTERNS } from '../../render/lights.js';
import { Check, Page, Segments, Slider } from '../parts.jsx';
import { ui, useUI } from '../store.js';
import { TOUCH } from '../../input/touch.js';

const Range = ({ k, unit = '', ...rest }) => <Slider {...rest} value={settings[k]} show={(v) => v + unit} onChange={(v) => ui.set(k, v)} />;
const Toggle = ({ k, ...rest }) => <Check {...rest} value={settings[k]} onChange={(v) => ui.set(k, v)} />;

export function Settings() {
  const { app } = useUI();
  return <Page><div className="cols">
    <section>
      <h3>Camera</h3>
      <Segments label="Camera" options={[['fpv', 'FPV'], ['chase', 'Cinematic'], ['ground', 'Line of sight']]} value={settings.camera} onChange={(v) => ui.set('camera', v)} />
      <Range k="tilt" label="Camera tilt" min={0} max={60} step={1} unit="°" />
      <Range k="fov" label="Field of view" min={60} max={110} step={1} unit="°" />
      <Range k="blur" label="Motion blur" min={0} max={1} step={0.1} />
      <Range k="analog" label="Analog video look" min={0} max={1} step={0.1} />
      <h3>Drone</h3>
      <Segments label="Drone" options={[['interceptor', 'Interceptor'], ['freestyle', 'Freestyle quad']]} value={settings.airframe} onChange={(v) => ui.set('airframe', v)} />
      <h3>Drone lights</h3>
      <Segments label="Drone lights" options={PATTERNS} value={settings.led} onChange={(v) => ui.set('led', v)} />
      <Toggle k="headlight" label="Headlight at night" />
      <h3>Sound</h3>
      <Range k="volume" label="Volume" min={0} max={1} step={0.05} />
    </section>
    <section>
      <h3>Flight</h3>
      <Range k="wind" label="Wind" min={0} max={10} step={0.5} unit=" m/s" />
      <Toggle k="damage" label="Hard hits end the flight" note="Off lets you bounce off anything" />
      <Toggle k="respawn" label="Return to the pad after a crash" />
      <Toggle k="infinite" label="Battery never runs down" />
      <Toggle k="ghost" label="Race your best lap" />
      <Toggle k="sticks" label="Show sticks while flying" />
      <h3>Graphics</h3>
      <Segments label="Graphics quality" options={[['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]} value={settings.quality} onChange={(v) => ui.set('quality', v)} />
      {settings.quality === 'auto' && <p className="note">Auto picked {app.quality === 'mobile' ? 'a lighter setting for phones and tablets' : `${app.quality} for this graphics card`}.</p>}
      <Toggle k="scaleAuto" label="Lower resolution to keep 60 fps" />
    </section>
  </div><p className="note">To see how many people play, this site counts visits: pilot name, place, type of device, and rooms joined. It does not store your address or location.</p></Page>;
}

const KEYS = [['W S', 'Climb and descend'], ['A D', 'Yaw left and right'], ['↑ ↓', 'Pitch forward and back'], ['← →', 'Roll left and right'], ['Space', 'Arm or disarm'], ['R', 'Reset to the pad'], ['C', 'Change camera'], ['M', 'Change flight mode'], ['F', 'Follow a friend, or take back control'], ['L', 'Change drone lights'], ['H', 'Hide the display'], ['Esc', 'Pause']];

export function Help() {
  return <Page><div className="cols">
    {TOUCH ? <section><h3>On-screen sticks</h3><dl>
      <dt>Left thumb</dt><dd>Up and down to climb and descend, sideways to turn.</dd>
      <dt>Right thumb</dt><dd>Moves the drone: forward, back, left and right.</dd>
      <dt>Let go</dt><dd>In Angle mode it levels itself and holds its height.</dd>
      <dt>Top buttons</dt><dd>Pause, camera, flight mode, and back to the pad.</dd>
    </dl></section> : <section><h3>Keyboard</h3><table><tbody>{KEYS.map(([k, what]) => <tr key={k}><th>{k.split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</th><td>{what}</td></tr>)}</tbody></table></section>}
    <section><h3>Flight modes</h3><dl>
      <dt>Angle</dt><dd>Sticks set the tilt. Let go and it levels itself. Start here if you are new.</dd>
      <dt>Horizon</dt><dd>Self-levels near centre, flips at full stick.</dd>
      <dt>Acro</dt><dd>Sticks set the rate of turn and nothing levels itself. This is how FPV pilots fly.</dd>
      <dt>Follow</dt><dd>In a room, press Follow and a friend’s name. Your drone flies itself behind theirs until you move a stick.</dd>
    </dl><p className="note">On the keyboard and on console controllers, Angle and Horizon also hold altitude when you let go of the throttle.</p></section>
  </div></Page>;
}
