import { useEffect, useState } from 'react';
import { LOCATIONS } from '../../world/layout.js';
import { PILOT_COLORS } from '../../net/net.js';
import { settings } from '../../settings.js';
import { Credits, Menu, Places, Times } from '../parts.jsx';
import { ui, useUI } from '../store.js';
import { TOUCH } from '../../input/touch.js';

const Calm = () => <button className="chip" aria-pressed={settings.calm} title="Still air, soft music, a gliding camera and no crashes" onClick={() => ui.set('calm', !settings.calm)}>Calm cruise</button>;
const Fly = () => <button className="go" autoFocus={!TOUCH} onClick={() => ui.app.fly()}>Fly</button>;
const find = (id) => LOCATIONS.find((l) => l.id === id) || LOCATIONS[0];

export function Home() {
  useUI(); const place = find(settings.location);
  return <Menu>
    <h1>{place.name}</h1><p className="lede">{place.blurb}</p>
    <Places current={place.id} />
    <div className="bar2"><Times /><Calm /><span className="gap" /><button onClick={() => ui.show('join')}>Fly with friends</button><Fly /></div>
    <Credits location={place.id} />
  </Menu>;
}

export function Join() {
  const { code, err } = useUI(), [name, setName] = useState(settings.name);
  useEffect(() => ui.wake(), []);
  return <><div className="veil" /><main className="sheet">
    <button className="bk" onClick={() => ui.show('home')}>Back</button>
    <h2>Fly with friends</h2>
    <label className="fld"><span>Your name</span><input name="pilot" maxLength={16} autoComplete="nickname" value={name} onChange={(e) => { setName(e.target.value); ui.set('name', e.target.value.trim() || 'Pilot'); }} /></label>
    <form onSubmit={(e) => { e.preventDefault(); ui.join(); }}>
      <label className="fld"><span>Have a room code?</span><input name="code" className="code" placeholder="ABCDE" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => ui.setCode(e.target.value)} /></label>
      <button className={code.length === 5 ? 'go' : ''}>Join</button>
    </form>
    <div className="or"><span>or</span></div>
    <button className={'wide' + (code.length === 5 ? '' : ' go')} onClick={() => ui.create()}>Make a new room</button>
    <p className="err" role="alert">{err}</p>
  </main></>;
}

function Crew({ room, me }) {
  return <ul className="crew">{PILOT_COLORS.map((colour, i) => {
    const p = room.pilots.find((x) => x.id === i);
    return <li key={i} style={{ '--c': colour }} className={p ? '' : 'open'}><i />{p ? p.name + (i === me ? ' (you)' : '') : 'Open'}{p && i === room.host && <em>host</em>}</li>;
  })}</ul>;
}

export function Room() {
  const { net } = useUI().app, room = net.room;
  if (!room) return <Join />;
  const host = net.isHost, place = find(room.location);
  return <Menu left={<button className="bk" onClick={() => ui.leave()}>Leave room</button>}>
    <div className="rc"><div><span>Room code</span><strong>{room.code}</strong></div><button onClick={() => ui.copyInvite()}>{TOUCH ? 'Invite friends' : 'Copy invite link'}</button><Crew room={room} me={net.id} /></div>
    <Places current={room.location} disabled={!host} />
    <div className="bar2">{host ? <Times /> : <p className="lede">{place.name}. The host picks the place.</p>}<Calm /><span className="gap" />{place.kind === 'race' && host && <button onClick={() => ui.race()}>Start race for everyone</button>}<Fly /></div>
  </Menu>;
}

export function Pause() {
  const { app } = useUI();
  return <><div className="veil" /><main className="pause">
    <h2>Paused</h2>
    <button className="go" autoFocus={!TOUCH} onClick={() => app.resume()}>Keep flying</button>
    {app.race.gates.length > 0 && app.net.isHost && <button onClick={() => ui.race()}>Start race for everyone</button>}
    <button onClick={() => ui.restart()}>Restart from the pad</button>
    <button onClick={() => ui.show('settings')}>Settings</button>
    <button onClick={() => app.toMenu()}>{app.net.online ? 'Back to the room' : 'Leave flight'}</button>
  </main></>;
}
