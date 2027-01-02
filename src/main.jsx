import { goSecure } from './lib/ios.js';
import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './styles.css';
import { UiHost, Loading } from './components/ui.jsx';
import { SiteLayout, Home, Fleet, CarPage, AuthPage, Credits } from './site/Site.jsx';
import Account from './site/Account.jsx';
import { STAFF_APP } from './lib/api.js';

// The admin console is loaded only when someone opens /admin, keeping the customer site light.
const Admin = lazy(() => import('./admin/Admin.jsx'));

goSecure();
createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/admin/*" element={<Suspense fallback={<Loading />}><Admin /></Suspense>} />
        {STAFF_APP ? <Route path="*" element={<Navigate to="/admin" replace />} /> : (
          <Route element={<SiteLayout />}>
            <Route path="/" element={<Home />} />
            <Route path="/fleet" element={<Fleet />} />
            <Route path="/car/:id" element={<CarPage />} />
            <Route path="/login" element={<AuthPage />} />
            <Route path="/credits" element={<Credits />} />
            <Route path="/account" element={<Account />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
      </Routes>
      <UiHost />
    </BrowserRouter>
  </React.StrictMode>,
);

// Installable app on phones (Add to Home screen). Skipped while developing and inside the packaged store apps.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !window.Capacitor) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
