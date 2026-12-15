// Loopback only. Android reaches this via adb reverse, never via the public server.
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const [tls, configPath] = process.argv.slice(2);
function makePlan({
  name,
  rounds = 1,
  seed = 733,
  layout,
  offset = 0,
  modes = ['first', 'return', 'preload', 'update'],
  web = true,
  skipBlocks = 0,
  probe,
}) {
  if (name === 'cache')
    return {
      name,
      probe,
      blocks: [
        {
          kind: 'shell',
          size: 0,
          variant: 'inline',
          round: 0,
          token: 'relaunch',
          path: '/field/v1/shell/0/inline',
          modes: [probe === 'restore' ? 'return' : 'first'],
        },
      ],
    };
  const run = randomBytes(4).toString('hex');
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const blocks = [];
  for (let round = offset; round < offset + rounds; round++) {
    const cases = Object.entries(layout).flatMap(([kind, sizes]) =>
      sizes.map((size) => ({ kind, size })),
    );
    for (let i = cases.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [cases[i], cases[j]] = [cases[j], cases[i]];
    }
    for (const { kind, size } of cases) {
      const variants = ['inline', 'split'];
      if ((round + size.toString(2).length + kind.length) % 2) variants.reverse();
      if (web && kind === 'shell') variants.splice(Math.floor(rand() * 3), 0, 'browser');
      for (const variant of variants) {
        const isWeb = variant === 'browser';
        blocks.push({
          kind,
          size,
          variant,
          round,
          token: run + blocks.length.toString(36),
          path: '/field/v1/' + kind + '/' + size + '/' + (isWeb ? 'split' : variant),
          modes: isWeb ? ['web', 'webWarm'] : modes,
        });
      }
    }
  }
  // Prime the RN process, WebView provider, store and both network stacks.
  const warmup = {
    kind: 'shell',
    size: 0,
    variant: 'split',
    round: -1,
    token: run + 'prime',
    path: '/field/v1/shell/0/split',
    modes: ['first', 'return'],
  };
  return { name, blocks: [warmup, ...blocks.slice(skipBlocks)] };
}

const server = createServer(
  { cert: readFileSync(join(tls, 'server.crt')), key: readFileSync(join(tls, 'server.key')) },
  async (req, res) => {
    if (req.method === 'GET' && req.url.split('?')[0] === '/plan') {
      const plan = makePlan(JSON.parse(readFileSync(configPath)));
      res
        .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(plan));
      return;
    }
    if (req.method === 'POST' && req.url === '/report') {
      let text = '';
      for await (const chunk of req) {
        text += chunk;
        if (text.length > 32768) return res.writeHead(413).end();
      }
      const event = JSON.parse(text);
      console.log(JSON.stringify(event));
      res.writeHead(204).end();
      return;
    }
    res.writeHead(404).end();
  },
);
server.listen(34687, '127.0.0.1', () => console.log('Loopback measurement controller ready'));
