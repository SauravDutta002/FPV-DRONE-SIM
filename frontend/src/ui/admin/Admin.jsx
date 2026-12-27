import { useEffect, useRef, useState } from 'react';
import { account } from '../../net/account.js';
import { ui, useUI } from '../store.js';
import { start } from './panel.js';
import './panel.css';

function Panel({ onSignedOut }) {
  useEffect(() => start(onSignedOut), []);
  return <div className="all">
    <section className="tiles" id="now" />
    <section><h3>Suggestions <span id="count" /></h3><div id="notes" /></section>
    <section><h3>Playing now</h3><div className="wrap" id="players" /></section>
    <section><h3>Open rooms</h3><div id="rooms" /></section>
    <div className="past"><h3>History</h3><div className="seg" id="period" role="radiogroup" aria-label="Period">{[[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']].map(([d, l]) => <button key={d} data-d={d}>{l}</button>)}</div></div>
    <section className="tiles" id="totals" />
    <div className="two"><section><h4>Visitors per day</h4><div className="plot" id="daily" /></section><section><h4>Places flown</h4><div className="plot" id="places" /></section></div>
    <section><h4>Latest visits</h4><div className="wrap" id="sessions" /></section>
    <section><h4>Latest rooms</h4><div className="wrap" id="past" /></section>
    <div id="tip" hidden />
  </div>;
}

/** Asks for Google again once the 12 hours are over. */
function Again({ onIn }) {
  const spot = useRef(null); useUI();
  useEffect(() => { account.button(spot.current, onIn); return () => { account.then = null; }; }, []);
  return <div className="again"><h3>Sign in again</h3><p>The admin panel closes 12 hours after you sign in.</p><div className="gsi" ref={spot} hidden={account.busy} />{account.busy && <p role="status">Signing you in</p>}<p className="err" role="alert">{account.err}</p></div>;
}

/** For the admin account only: the menu shows the way here, and the server decides what it gets to see. */
export default function Admin() {
  const [out, setOut] = useState(false);
  return <><div className="veil" /><main className="page adm"><header><button className="bk" onClick={() => ui.back()}>Back</button><h2>Admin panel</h2>{!out && <span id="fresh" role="status" />}</header>
    {out ? <Again onIn={() => (account.me?.admin ? setOut(false) : ui.back())} /> : <Panel onSignedOut={() => setOut(true)} />}</main></>;
}
