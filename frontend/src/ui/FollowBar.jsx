import { useRef } from 'react';
import { PILOT_COLORS } from '../net/net.js';
import { useFrame, useUI } from './store.js';

/** One button per friend in the air. Press it and your drone flies itself behind theirs. */
export default function FollowBar() {
  const { app } = useUI(), dist = useRef(null), on = app?.state === 'fly' && !app.busy && app.net.online && app.lock <= 0, id = app?.following ?? null;
  useFrame(() => { if (!dist.current || app.following === null) return; const m = app.remotes.get(app.following), s = m ? `${Math.round(m.dist || 0)} m` : ''; if (dist.current.textContent !== s) dist.current.textContent = s; });
  if (!on) return null;
  const name = (k) => app.net.room.pilots.find((p) => p.id === k)?.name || 'Pilot', others = [...app.remotes.keys()].filter((k) => app.net.room.pilots.some((p) => p.id === k)); if (!others.length) return null;
  if (id !== null) return <div id="follow"><span style={{ '--c': PILOT_COLORS[id] }}><i />Following {name(id)}<b ref={dist} /></span><button onClick={() => app.stopFollow()}>Take control</button></div>;
  return <div id="follow">{others.map((k) => <button key={k} style={{ '--c': PILOT_COLORS[k] }} onClick={(e) => { e.currentTarget.blur(); app.startFollow(k); }}><i />Follow {name(k)}</button>)}</div>;
}
