import { Suspense, lazy, useEffect, useRef } from 'react';
import { ui, useUI } from './ui/store.js';
import Osd from './ui/Osd.jsx';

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
  return <div id="load" className={load.done ? 'gone' : ''}><div><b>Kestrel</b><p id="loadmsg">{load.msg}</p><i><em style={{ transform: `scaleX(${load.k})` }} /></i></div></div>;
}

function Toast() {
  const { message, messageOn } = useUI();
  return <div id="toast" role="status" aria-live="polite" className={messageOn ? 'on' : ''}>{message}</div>;
}

export default function App() {
  const view = useRef(null), osd = useRef(null), { name, app } = useUI();
  useEffect(() => { start(view.current, osd.current); }, []);
  return <>
    <canvas id="view" ref={view} aria-label="Simulator view" />
    <Osd ref={osd} />
    <div id="ui" onClickCapture={() => app?.audio.start()}>{name && <Suspense fallback={null}><Screen name={name} /></Suspense>}</div>
    <Toast />
    <Loading />
  </>;
}
