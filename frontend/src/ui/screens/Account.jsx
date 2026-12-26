import { useEffect, useRef, useState } from 'react';
import { account } from '../../net/account.js';
import { settings } from '../../settings.js';
import { ui, useUI } from '../store.js';

export function Account() {
  useUI(); const spot = useRef(null), [sure, setSure] = useState(false), inside = !!account.me;
  useEffect(() => { ui.wake(); if (!inside && spot.current) account.button(spot.current); }, [inside]);
  return <><div className="veil" /><main className="sheet">
    <button className="bk" onClick={() => ui.back()}>Back</button>
    {inside ? <>
      <h2>{settings.name}</h2>
      <p>You are signed in. Your name, controls, tuning and best laps are saved and will be there on your other devices.</p>
      <label className="fld"><span>Pilot name</span><input name="pilot" maxLength={16} autoComplete="nickname" defaultValue={settings.name} onChange={(e) => ui.set('name', e.target.value.trim() || 'Pilot')} /></label>
      <button className="wide" disabled={account.busy} onClick={() => account.leave()}>Sign out</button>
      {sure ? <div className="ask"><p>This deletes your saved settings and best laps from the server. This device keeps its copy.</p><div className="cta"><button className="go" disabled={account.busy} onClick={() => account.leave(true)}>Delete account</button><button onClick={() => setSure(false)}>Keep it</button></div></div>
        : <button className="link" onClick={() => setSure(true)}>Delete my account</button>}
    </> : <>
      <h2>Sign in</h2>
      <p>Keep your name, controls, tuning and best laps, and find them on your other devices. You can fly without it.</p>
      <div className="gsi" ref={spot} hidden={account.busy} />
      {account.busy && <p role="status">Signing you in. The first time can take about a minute.</p>}
      <p className="note">Google confirms who you are. We store the number Google gives your account, your pilot name and your game settings, and not your email address.</p>
    </>}
    <p className="err" role="alert">{account.err}</p>
  </main></>;
}
