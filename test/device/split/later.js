import React, { useEffect } from 'react';
import './later.css';

export default function Details() {
  useEffect(() => {
    const color = getComputedStyle(document.querySelector('h2')).color;
    window.ReactNativeWebView.postMessage(
      JSON.stringify({
        name: 'split',
        url: location.href,
        starts: window.starts,
        color,
        entries: performance.getEntriesByType('resource').map((entry) => entry.name),
      }),
    );
  }, []);
  return React.createElement('h2', null, 'Lazy details');
}
