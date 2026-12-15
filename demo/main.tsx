import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const profiles = [
  { name: 'Slow', mbps: 1.6, rtt: 150 },
  { name: 'Mobile', mbps: 10, rtt: 80 },
  { name: 'Fast', mbps: 50, rtt: 30 },
];

function App() {
  const [network, changeNetwork] = useState(1);
  const [extra, setExtra] = useState(48);
  const [bytes, setBytes] = useState<number>();
  const [fcp, setFcp] = useState<number>();
  const { mbps, rtt } = profiles[network]!;
  const budget = (mbps * rtt) / 8;
  const transfer = (extra * 8) / mbps;
  const saved = Math.round(rtt - transfer);
  const inline = document.querySelector('script[src]') === null;

  useEffect(() => {
    const observe = () => {
      const paint = performance.getEntriesByName('first-contentful-paint')[0];
      if (!paint) return;
      setFcp(Math.round(paint.startTime));
      const host = window as Window & {
        ReactNativeWebView?: { postMessage(value: string): void };
      };
      host.ReactNativeWebView?.postMessage(
        JSON.stringify({ type: 'webapp:paint', inline, fcp: paint.startTime }),
      );
    };
    const observer =
      typeof PerformanceObserver === 'function' &&
      PerformanceObserver.supportedEntryTypes?.includes('paint')
        ? new PerformanceObserver(observe)
        : undefined;
    observer?.observe({ type: 'paint', buffered: true });
    observe();
    // The calculator works offline. Only the measured build size needs a service response.
    void fetch('/api/metrics')
      .then((response) => response.json())
      .then((metrics) => setBytes(metrics.brotliBytes))
      .catch(() => {});
    return () => observer?.disconnect();
  }, [inline]);

  return (
    <main>
      <header>
        <a href="https://github.com/jingjing2222/react-native-webapp" className="repo">
          <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
            <rect width="24" height="24" rx="6" fill="currentColor" />
            <path
              d="m12 4-8 5 8 5 8-5-8-5Zm-8 9 8 5 8-5"
              stroke="#bcf7a7"
              strokeWidth="2"
              fill="none"
            />
          </svg>
          react-native-webapp
        </a>
        <span className="mode">{inline ? 'Inline HTML' : 'Web HTML'}</span>
      </header>
      <h1>Inline budget</h1>
      <p>
        How much extra data can you send before it costs more than one saved network round
        trip?
      </p>
      <section>
        <div className="tabs" role="group" aria-label="Network profile">
          {profiles.map((p, i) => (
            <button
              key={p.name}
              aria-pressed={i === network}
              onClick={() => changeNetwork(i)}
            >
              {p.name}
            </button>
          ))}
        </div>
        <div className="row">
          <span>{mbps} Mbps</span>
          <span>{rtt} ms round trip</span>
        </div>
        <label htmlFor="extra">Extra compressed payload</label>
        <div className="number">
          {extra} <small>KB</small>
        </div>
        <input
          id="extra"
          type="range"
          min="0"
          max="300"
          step="1"
          value={extra}
          onChange={(e) => setExtra(Number(e.target.value))}
        />
        <div className="row">
          <span>0 KB</span>
          <span>300 KB</span>
        </div>
        <div className="estimate" data-over={saved < 0}>
          <strong>
            {saved === 0
              ? 'Break-even'
              : `${Math.abs(saved)} ms ${saved > 0 ? 'saved' : 'added'}`}
          </strong>
          <span>Break-even at {budget} KB</span>
        </div>
        <p className="note">
          This cold-load estimate assumes one blocking request saved. It excludes parsing, CPU
          time and cache hits.
        </p>
      </section>
      <footer>
        <span>
          Inline build · Brotli <b>{bytes ? (bytes / 1000).toFixed(1) + ' KB' : '—'}</b>
        </span>
        <span>
          Web FCP <b>{fcp ? fcp + ' ms' : '—'}</b>
        </span>
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
