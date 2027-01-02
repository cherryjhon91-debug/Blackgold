import Icon from './icons.jsx';
import { BASE, STAFF_APP } from '../lib/api.js';
import { IOS, ON_HOME_SCREEN } from '../lib/ios.js';

const APPS = [
  ['Customer app', 'Browse cars, book, pay and track your trips from your phone.', 'BlackGold-Customer'],
  ['Staff app', 'For the Black Gold team: handovers, returns, inspections and photos.', 'BlackGold-Staff'],
];

// iPhones cannot install an APK. There the staff console is put on the Home Screen from Safari and opens like an app.
const IphoneSteps = () => {
  const address = `https://${BASE ? new URL(BASE).hostname : location.hostname}/admin`;
  return (
    <div className="app-get"><div className="stack tight grow"><b>Staff app on an iPhone</b><span className="small muted">1. Open <a className="gold" href={address}>{address}</a> in Safari.<br />2. Tap the Share button, then "Add to Home Screen".<br />3. Open "BG Staff" from the Home Screen and sign in. Allow the camera and the location when the phone asks.</span></div></div>
  );
};

// The Android apps to download. Inside the phone app the link opens in the phone's browser, which does the download.
// The customer app is hidden from the website for now: only the admin panel (all) lists it. To show it again, pass "all" on the home page too.
export default function AppDownloads({ all = false }) {
  const apps = all ? APPS : APPS.filter(([, , file]) => file !== 'BlackGold-Customer');
  if (ON_HOME_SCREEN) return null;
  if (IOS) return <div className="card pad stack"><h3>iPhone app</h3><IphoneSteps /></div>;
  return (
    <div className="card pad stack">
      <div><h3>{apps.length > 1 ? 'Android apps' : apps[0][0]}</h3><div className="small muted">Download on an Android phone, or scan the code with the phone's camera. After downloading, open the file and allow "Install from this source" if the phone asks.</div></div>
      <div className="grid g2">
        {apps.map(([name, text, file]) => (
          <div key={file} className="app-get">
            <img src={`${BASE}/apps/${file}-QR.png`} alt={`QR code to download the ${name}`} width="96" height="96" loading="lazy" />
            <div className="stack tight grow"><b>{name}</b><span className="small muted">{text}</span>
              <a className="btn primary sm" href={`${BASE}/apps/${file}.apk`} download target="_blank" rel="noopener" style={{ alignSelf: 'flex-start' }}><Icon name="phone" size={15} />Download APK</a></div>
          </div>
        ))}
        {all && !STAFF_APP && <IphoneSteps />}
      </div>
    </div>
  );
}
