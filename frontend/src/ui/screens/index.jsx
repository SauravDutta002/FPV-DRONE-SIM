import { lazy } from 'react';
import { Account } from './Account.jsx';
import { Home, Join, Pause, Room } from './Menu.jsx';
import { Help, Settings } from './Settings.jsx';
import Radio from './Radio.jsx';
import Tune from './Tune.jsx';

const Admin = lazy(() => import('../admin/Admin.jsx'));      // only the admin ever downloads it
const SCREENS = { admin: Admin, home: Home, join: Join, room: Room, pause: Pause, settings: Settings, help: Help, radio: Radio, tune: Tune, account: Account };

export default function Screen({ name }) { const S = SCREENS[name]; return <S key={name} />; }
