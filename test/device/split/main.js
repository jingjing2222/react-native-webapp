import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './main.css';

window.starts = (window.starts ?? 0) + 1;
for (const type of ['error', 'unhandledrejection']) {
  window.addEventListener(type, (event) =>
    window.ReactNativeWebView?.postMessage(
      JSON.stringify({ error: String(event.message ?? event.reason) }),
    ),
  );
}
const Page = lazy(() => import('./later.js'));
const root = createRoot(document.querySelector('main'));
root.render(React.createElement('h1', null, 'First screen'));

// The device fixture explicitly opens this feature after the first paint.
window.openDetails = () => {
  root.render(React.createElement(Suspense, { fallback: null }, React.createElement(Page)));
};
