// This function is serialized into the page before any React or workload code.
export function boot(config) {
  const post = (data) => window.ReactNativeWebView?.postMessage(JSON.stringify(data));
  const fail = (error) => post({ error: String(error) });
  window.addEventListener('error', (event) => fail(event.message || 'asset error'));
  const frame = () =>
    new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())));
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const version = /^#[a-z0-9]+$/.test(location.hash) ? location.hash.slice(1) : 'default';
  const asset = (file) => file + '?v=' + version;
  const script = (file) =>
    new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.onload = () => resolve();
      node.onerror = () => reject(Error('Could not load ' + file));
      node.src = asset(file);
      document.head.appendChild(node);
    });
  const lab = (window.field = { ...config, initial: Promise.resolve(), fail });
  const { kind, inline, resource } = config;
  if (resource) lab.url = asset(resource);
  if (!inline && kind === 'script') lab.initial = script(resource);
  if (!inline && kind === 'shell') {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = asset(config.css);
    lab.initial = new Promise((resolve) => {
      css.onload = () => resolve();
    });
    document.head.appendChild(css);
  }
  if (kind === 'image') {
    lab.photo = new Image();
    lab.photo.fetchPriority = 'high';
    lab.photo.src = inline ? document.getElementById('data').textContent : lab.url;
  }
  let lcp = 0;
  if (PerformanceObserver.supportedEntryTypes.includes('largest-contentful-paint')) {
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  }
  lab.measure = async () => {
    try {
      if (kind === 'image') await document.querySelector('img').decode();
      await frame();
      const ready = await frame();
      const firstPaint = () =>
        performance.getEntriesByName('first-contentful-paint')[0]?.startTime;
      await delay(55);
      for (let i = 0; i < 40 && !firstPaint(); i++) await delay(25);
      if (!firstPaint()) throw Error('FCP unavailable');
      const paint = lcp;
      let action = 0;
      if (kind === 'later') {
        const loaded = new Promise((resolve) => {
          lab.more = resolve;
        });
        const click = performance.now();
        document.getElementById('more').click();
        await loaded;
        await frame();
        action = (await frame()) - click;
      }
      // The browser's same-origin resource timings distinguish reuse from a transfer.
      const requests = performance
        .getEntriesByType('resource')
        .filter((e) => e.name.includes('/field/assets/'));
      post({
        href: location.href,
        epoch: performance.timeOrigin,
        fcp: firstPaint(),
        ready,
        lcp: paint,
        action,
        requests: requests.length,
        transfer: requests.reduce((n, e) => n + e.transferSize, 0),
        wire: requests.reduce((n, e) => n + e.encodedBodySize, 0),
        assetMs: Math.max(0, ...requests.map((e) => e.duration)),
        cached: requests.filter((e) => e.transferSize === 0).length,
        lastByte: Math.max(0, ...requests.map((e) => e.responseEnd)),
      });
    } catch (e) {
      fail(e);
    }
  };
  if (!inline && kind === 'shell') script(config.js).catch(fail);
}
