import React, { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

const lab = window.field;
function Collection() {
  const [count, setCount] = useState(0);
  const { kind, url, inline } = lab;
  const list = window.inventory;
  useLayoutEffect(() => {
    void lab.measure();
  }, []);
  return (
    <main>
      <p>WebApp • Field test</p>
      <h1>Studio collection</h1>
      {kind === 'image' && (
        <img
          alt="A procedural landscape"
          src={lab.photo.src}
          width="768"
          height="384"
          fetchPriority="high"
        />
      )}
      <p>
        {kind} · {inline ? 'Inline' : 'Separate'} · {lab.size} KiB target
      </p>
      {kind === 'script' && (
        <section>
          {list.slice(0, 5).map((row) => (
            <article key={row[0]}>
              <b>Item {row[0]}</b>
              <span>{row[1].slice(0, 12)}</span>
              <strong>${row[2]}</strong>
            </article>
          ))}
        </section>
      )}
      {kind === 'later' && (
        <button
          id="more"
          onClick={async () => {
            try {
              const items = inline
                ? JSON.parse(document.getElementById('data').textContent)
                : await (await fetch(url)).json();
              setCount(items.length);
              lab.more();
            } catch (e) {
              lab.fail(e);
            }
          }}
        >
          View inventory {count || ''}
        </button>
      )}
      <button onClick={() => setCount(count + 1)}>Save selection {count || ''}</button>
    </main>
  );
}

lab.initial
  .then(() => createRoot(document.getElementById('root')).render(<Collection />))
  .catch(lab.fail);
