import { Account } from './Account.jsx';
import { Home, Join, Pause, Room } from './Menu.jsx';
import { Help, Settings } from './Settings.jsx';
import Radio from './Radio.jsx';
import Tune from './Tune.jsx';

const SCREENS = { home: Home, join: Join, room: Room, pause: Pause, settings: Settings, help: Help, radio: Radio, tune: Tune, account: Account };

export default function Screen({ name }) { const S = SCREENS[name]; return <S key={name} />; }
