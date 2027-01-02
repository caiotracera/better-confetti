// Runs the browser tests in any browser that a command can open:
//   node browser-tests/run.mjs firefox --headless {url}
// Without a command, it prints the URL and waits for you to open it.
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const TIMEOUT = 5 * 60_000;
/** Longer than any single test can take. */
const STALL_DELAY = 60_000;
// Fixed so that `adb reverse` can map it
const PORT = 4173;
const url = `http://localhost:${PORT}/`;
const root = new URL('../', import.meta.url);
const output = new URL('browser-tests/output/', root);
const types = { '.html': 'text/html', '.js': 'text/javascript' };
const command = process.argv.slice(2);

async function finish(body) {
  const { userAgent, dpr, results, images } = JSON.parse(body);
  await mkdir(output, { recursive: true });
  for (const [name, url] of Object.entries(images)) {
    const file = new URL(`${name.replace(/\W+/g, '-')}.png`, output);
    await writeFile(file, Buffer.from(url.split(',')[1], 'base64'));
  }

  console.log(`${userAgent}\nPixel ratio: ${dpr}\n`);
  for (const { name, ok, detail } of results) {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
  }
  return results.length > 0 && results.every((result) => result.ok) ? 0 : 1;
}

let lastRequest = Date.now();
let lastProgress = 'nothing';
const server = createServer(async (request, response) => {
  lastRequest = Date.now();
  if (request.method === 'POST') {
    // Any other page open on this machine could send a fake result
    const isKnown = request.url === '/report' || request.url === '/progress';
    if (!isKnown || request.headers.origin !== new URL(url).origin) {
      response.writeHead(403).end();
      return;
    }
    const chunks = [];
    for await (const chunk of request) {
      chunks.push(chunk);
    }
    response.end();
    const body = Buffer.concat(chunks).toString();
    if (request.url === '/report') {
      exit(await finish(body));
    }
    lastProgress = body;
    console.log(`Running: ${body}`);
    return;
  }

  console.log(`GET ${request.url}`);

  const path = request.url === '/' ? '/browser-tests/index.html' : request.url;
  const isPublic = /^\/(dist|browser-tests)\/[\w-]+(\.[\w-]+)+$/.test(path);
  const content = isPublic ? await readFile(new URL(`.${path}`, root)).catch(() => null) : null;
  response.writeHead(content === null ? 404 : 200, {
    'content-type': types[extname(path)] ?? 'application/octet-stream',
  });
  response.end(content ?? '');
});

const browsers = [];
function exit(code) {
  for (const browser of browsers) {
    browser.kill();
  }
  process.exit(code);
}

function open() {
  const [file, ...args] = command.map((part) => part.replace('{url}', url));
  const browser = spawn(file, args, { stdio: 'inherit' });
  browsers.push(browser);
  browser.on('error', (error) => {
    console.error(error.message);
    exit(1);
  });
}

server.listen(PORT, '127.0.0.1', () => {
  if (command.length === 0) {
    console.log(`Open ${url}`);
    return;
  }

  open();
  // A browser that is still starting can lose the URL, and the Android one sometimes closes
  setInterval(() => {
    if (Date.now() - lastRequest > STALL_DELAY) {
      // GitHub shows this on the run page, even when the second try passes
      console.log(`::warning::The page stopped after "${lastProgress}", opening it again.`);
      lastRequest = Date.now();
      open();
    }
  }, 1000);
  setTimeout(() => {
    console.error('The browser never reported back.');
    exit(1);
  }, TIMEOUT);
});
