import { useEffect, useState } from 'react';
import { LOCATIONS } from '../../world/layout.js';
import { PILOT_COLORS } from '../../net/net.js';
import { settings } from '../../settings.js';
import { Check, Credits, Menu, Places, Times } from '../parts.jsx';
import { ui, useUI } from '../store.js';
import { TOUCH } from '../../input/touch.js';

const Calm = () => <Check label="Calm cruise" note="Still air, soft music, a gliding camera and no crashes" value={settings.calm} onChange={(v) => ui.set('calm', v)} />;

export function Home() {
  useUI();
  return <Menu>
    <h1>Kestrel</h1>
    <p className="lede">{TOUCH ? 'Real quad physics. Fly with your thumbs, or plug in a transmitter.' : 'Real quad physics, flown with your own transmitter.'}</p>
    <Places current={settings.location} />
    <Times />
    <Calm />
    <div className="cta"><button className="go" autoFocus={!TOUCH} onClick={() => ui.app.fly()}>Fly</button><button className="alt" onClick={() => ui.show('join')}>Fly with friends</button></div>
    <Credits location={settings.location} />
  </Menu>;
}

export function Join() {
  const { code, err } = useUI(), [name, setName] = useState(settings.name);
  useEffect(() => ui.wake(), []);
  return <Menu>
    <button className="bk" onClick={() => ui.show('home')}>Back</button>
    <h2>Fly with friends</h2>
    <p className="lede">Up to four pilots in the same sky. One makes a room, the rest type its code.</p>
    <label className="fld"><span>Your name</span><input name="pilot" maxLength={16} autoComplete="nickname" value={name} onChange={(e) => { setName(e.target.value); ui.set('name', e.target.value.trim() || 'Pilot'); }} /></label>
    <button className="go wide" onClick={() => ui.create()}>Make a room</button>
    <form onSubmit={(e) => { e.preventDefault(); ui.join(); }}>
      <label className="fld"><span>Room code</span><input name="code" className="code" placeholder="ABCDE" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => ui.setCode(e.target.value)} /></label>
      <button className="alt">Join</button>
    </form>
    <p className="err" role="alert">{err}</p>
  </Menu>;
}

function Crew({ room, me }) {
  return <ul className="crew">{PILOT_COLORS.map((colour, i) => {
    const p = room.pilots.find((x) => x.id === i);
    return <li key={i} style={{ '--c': colour }} className={p ? '' : 'open'}><i />{p ? p.name + (i === me ? ' (you)' : '') : 'Open spot'}{p && i === room.host && <em>host</em>}</li>;
  })}</ul>;
}

export function Room() {
  const { net } = useUI().app, room = net.room;
  if (!room) return <Join />;
  const host = net.isHost, race = LOCATIONS.find((l) => l.id === room.location).kind === 'race';
  return <Menu>
    <button className="bk" onClick={() => ui.leave()}>Leave room</button>
    <div className="rc"><div><span>Room code</span><strong>{room.code}</strong></div><button className="alt" onClick={() => ui.copyInvite()}>{TOUCH ? 'Invite friends' : 'Copy invite link'}</button></div>
    <Crew room={room} me={net.id} />
    {!host && <p className="lede sm">The host picks the location.</p>}
    <Places current={room.location} disabled={!host} />
    <Times disabled={!host} />
    <Calm />
    <div className="cta"><button className="go" autoFocus={!TOUCH} onClick={() => ui.app.fly()}>Fly</button>{race && host && <button className="alt" onClick={() => ui.race()}>Start race for everyone</button>}</div>
  </Menu>;
}

export function Pause() {
  const { app } = useUI();
  return <><div className="veil" /><main className="pause">
    <h2>Paused</h2>
    <button className="go" autoFocus={!TOUCH} onClick={() => app.resume()}>Keep flying</button>
    {app.race.gates.length > 0 && app.net.isHost && <button onClick={() => ui.race()}>Start race for everyone</button>}
    <button onClick={() => ui.restart()}>Restart from the pad</button>
    <button onClick={() => ui.show('radio')}>Transmitter</button>
    <button onClick={() => ui.show('tune')}>Rates and PIDs</button>
    <button onClick={() => ui.show('settings')}>Settings</button>
    <button onClick={() => ui.show('help')}>Controls</button>
    <button onClick={() => app.toMenu()}>{app.net.online ? 'Back to the room' : 'Leave flight'}</button>
  </main></>;
}
