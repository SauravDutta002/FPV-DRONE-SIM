import { Suspense, lazy, useEffect, useRef } from 'react';
import { ui, useUI } from './ui/store.js';
import Osd from './ui/Osd.jsx';
import TouchControls from './ui/TouchControls.jsx';
import FollowBar from './ui/FollowBar.jsx';
import Feedback from './ui/Feedback.jsx';
import { TOUCH, fullscreen } from './input/touch.js';

// The simulator and the screens download behind the loading view
const screens = () => import('./ui/screens/index.jsx');
const Screen = lazy(screens);

let started = false;   // one simulator per page, even when React mounts twice in development
async function start(canvas, osd) {
  if (started) return;
  started = true;
  try {
    const [{ Sim }] = await Promise.all([import('./game/sim.js'), screens()]);
    await new Sim().init(canvas, osd);
  } catch (e) { console.error(e); ui.progress('The simulator failed to start: ' + e.message); }
}

function Loading() {
  const { load } = useUI();
  if (load.gone) return null;
  const p = load.place, file = p ? `places/${p.id}-wide.webp` : 'places/loading.webp';
  return <div id="load" className={load.done ? 'gone' : ''}>
    <img src={`${import.meta.env.BASE_URL}${file}${p ? `?v=${__VERSIONS__[file]}` : ''}`} alt="" />
    <div className="word"><b>{p ? p.name : 'Kestrel'}</b><p id="loadmsg">{load.msg}</p></div>
    <span className="pct" aria-hidden="true">{Math.round(load.k * 100)}%</span>
    <i role="progressbar" aria-label="Loading" aria-valuenow={Math.round(load.k * 100)}><em style={{ transform: `scaleX(${load.k})` }} /></i>
  </div>;
}

function Toast() {
  const { message, messageOn } = useUI();
  return <div id="toast" role="status" aria-live="polite" className={messageOn ? 'on' : ''}>{message}</div>;
}

// On phones the first tap also fills the screen. Not while typing: the keyboard needs the room.
let filled = !TOUCH;
function firstTap(e) { if (!filled && ui.name !== 'join' && !e.target.closest('input,textarea')) { filled = true; fullscreen(); } }

export default function App() {
  const view = useRef(null), osd = useRef(null), { name, app, note } = useUI();
  useEffect(() => { document.documentElement.classList.toggle('touch', TOUCH); start(view.current, osd.current); }, []);
  return <>
    <canvas id="view" ref={view} aria-label="Simulator view" />
    <Osd ref={osd} />
    <div id="ui" onClickCapture={(e) => { app?.audio.start(); firstTap(e); }}>{name && <Suspense fallback={null}><Screen name={name} /></Suspense>}</div>
    {note.open && <Feedback />}
    <TouchControls />
    <FollowBar />
    <Toast />
    <Loading />
  </>;
}
