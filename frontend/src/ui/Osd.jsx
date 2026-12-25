import { memo, useImperativeHandle, useRef } from 'react';
import { fmt } from '../game/race.js';
import { PILOT_COLORS } from '../net/net.js';
import Gimbals from './Gimbals.jsx';
import { useUI } from './store.js';

function Leaderboard() {
  const { app } = useUI(), room = app?.net?.room;
  if (!room || !app.board.size) return null;
  const rows = [...app.board].sort((a, b) => b[1].laps - a[1].laps || (a[1].total ?? 1e9) - (b[1].total ?? 1e9) || a[1].best - b[1].best);
  return <ol className="board">{rows.map(([id, r]) => <li key={id} style={{ '--c': PILOT_COLORS[id] }}><b>{room.pilots.find((p) => p.id === id)?.name || 'Left'}</b><span>{r.total ? fmt(r.total) : 'lap ' + r.laps}</span></li>)}</ol>;
}

/** Markup for the goggle display. The OSD class in osd.js writes the changing values straight to these nodes every frame. */
export default memo(function Osd({ ref }) {
  const root = useRef(null), sticks = useRef(null);
  useImperativeHandle(ref, () => ({ root: root.current, sticks: sticks.current }), []);
  return <div id="osd" ref={root} hidden>
    <div className="hz" aria-hidden="true"><div className="hzl"><i /><i /></div><b /></div>
    <div className="o tl"><div className="race"><span data-t="lapn" /><strong data-t="lap" /><span data-t="last" /><span data-t="best" /></div><Leaderboard /></div>
    <div className="o tr"><span data-t="mode" /><span data-t="time" /><span data-t="link" /><span data-t="fps" /></div>
    <div className="o ml"><strong data-t="speed" /><span>km/h</span></div>
    <div className="o mr"><strong data-t="alt" /><span>m</span><span data-t="vs" /></div>
    <div className="o bl"><strong data-t="cell" /><span data-t="pack" /><div className="bar"><i /></div></div>
    <div className="o br"><Gimbals ref={sticks} size="sm" /></div>
    <div className="mid"><strong data-t="big" /><span data-t="warn" /></div>
    <div className="ptr" hidden><svg viewBox="0 0 24 24"><path d="M12 2l8 18-8-4-8 4z" /></svg><span /></div>
    <div className="place" />
    <div className="tags" />
  </div>;
});
