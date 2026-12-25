import { useImperativeHandle, useRef } from 'react';

const Gimbal = ({ ref }) => <div className="gim"><svg viewBox="-50 -50 100 100" aria-hidden="true"><circle r="46" /><path d="M-46 0H46M0-46V46" /></svg><i ref={ref} /></div>;

/** Mode 2 stick display: left throttle and yaw, right pitch and roll. Moved through ref.set(), never by re-rendering. */
export default function Gimbals({ size = '', ref }) {
  const left = useRef(null), right = useRef(null);
  useImperativeHandle(ref, () => {
    const put = (e, x, y) => { if (e) e.style.transform = `translate(${(x * 41).toFixed(1)}%,${(-y * 41).toFixed(1)}%)`; };
    return { set(s) { put(left.current, s.yaw, s.throttle * 2 - 1); put(right.current, s.roll, s.pitch); } };
  }, []);
  return <div className={'gims ' + size}><Gimbal ref={left} /><Gimbal ref={right} /></div>;
}
