import { useEffect, useRef, useState } from 'react';
import { TOUCH } from '../input/touch.js';
import { Segments } from './parts.jsx';
import { ui, useUI } from './store.js';

const HINT = { idea: 'What would make it better?', map: 'Which place would you like to fly?', problem: 'What went wrong, and where?' };

/** A short note to the makers. Comes up once, after someone's first flight, and from the menu whenever they like. */
export default function Feedback() {
  const { note } = useUI(), box = useRef(null), field = useRef(null), [state, setState] = useState('');
  useEffect(() => { box.current.showModal(); (TOUCH ? box.current : field.current).focus(); ui.wake(); }, []);
  const send = async (e) => {
    e.preventDefault(); if (note.text.trim().length < 3) { setState('Write a few words first.'); field.current.focus(); return; }
    setState('Sending'); setState((await ui.sendNote()) || '');
  };
  const busy = state === 'Sending';
  return <dialog className="note-box" ref={box} tabIndex={-1} aria-labelledby="note-h" onCancel={(e) => { e.preventDefault(); ui.closeNote(); }} onKeyDown={(e) => e.stopPropagation()}>
    <form onSubmit={send}>
      <h2 id="note-h">{note.asked ? 'How was your flight?' : 'Send feedback'}</h2>
      <p>Want a new map, or found something to fix? Tell us.</p>
      <Segments label="About" options={[['idea', 'Idea'], ['map', 'New map'], ['problem', 'Problem']]} value={note.kind} disabled={busy} onChange={(kind) => ui.setNote({ kind })} />
      <textarea ref={field} name="note" rows={4} maxLength={500} aria-label="Your message" placeholder={HINT[note.kind]} value={note.text} disabled={busy} onChange={(e) => { ui.setNote({ text: e.target.value }); if (state) setState(''); }} />
      <p className={state ? "err" : "note"} role="status">{state || "Your pilot name is sent with it."}</p>
      <div className="cta"><button className="go" disabled={busy}>Send</button><button type="button" onClick={() => ui.closeNote()}>{note.asked ? 'Not now' : 'Cancel'}</button></div>
    </form>
  </dialog>;
}
