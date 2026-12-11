'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

const project = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(project, 'index.html'), 'utf8');
const credits = fs.readFileSync(path.join(project, 'image-credits.html'), 'utf8');
const menuSource = fs.readFileSync(path.join(project, 'menu.js'), 'utf8');
const css = fs.readFileSync(path.join(project, 'style.css'), 'utf8');
const baseUrl = process.env.SITE_BASE_URL || 'http://127.0.0.1:8080';

class Element {
  constructor(tagName = 'div') {
    this.tagName = tagName;
    this.children = [];
    this.listeners = Object.create(null);
    this.hidden = false;
    this.value = '';
    this.text = '';
    this.className = '';
    this.href = '';
    this.target = '';
    this.rel = '';
    this.attributes = Object.create(null);
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; this.text = ''; }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return this.text + this.children.map(node => node.textContent || '').join(''); }
}

function makeApp(storage = new Map()) {
  const ids = Object.create(null);
  for (const id of ['menu-products', 'product-search', 'search-status', 'cart-count', 'cart-panel', 'cart-toggle']) ids[id] = new Element(id);
  ids['cart-panel'].hidden = true;
  const document = { getElementById: id => ids[id], createElement: tag => new Element(tag) };
  const localStorage = { getItem: key => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, value) };
  vm.runInNewContext(menuSource, { document, Map, localStorage, encodeURIComponent });
  return { ids, storage };
}

function descendants(root) {
  const result = [];
  const visit = element => { result.push(element); for (const child of element.children) visit(child); };
  visit(root);
  return result;
}

function menuData() {
  const end = menuSource.indexOf('\nconst digits');
  assert.notEqual(end, -1, 'menu data block is present');
  const context = {};
  vm.runInNewContext(`${menuSource.slice(0, end)}\nglobalThis.snapshot = menu;`, context);
  return JSON.parse(JSON.stringify(context.snapshot));
}

function anchors(source) {
  return [...source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map(([, attributes, body]) => ({
    href: attributes.match(/\bhref="([^"]*)"/i)?.[1],
    targetBlank: /\btarget="_blank"/i.test(attributes),
    rel: attributes.match(/\brel="([^"]*)"/i)?.[1] || '',
    label: body.replace(/<[^>]*>/g, '').trim()
  }));
}

test('all menu items render with an order button; categories and catalogue stay intact', () => {
  const app = makeApp();
  const cards = descendants(app.ids['menu-products']).filter(node => node.tagName === 'article');
  const data = menuData();
  assert.equal(data.length, 9);
  assert.equal(data.reduce((sum, category) => sum + category.products.length, 0), 63);
  assert.equal(cards.length, 63);
  for (const card of cards) assert.ok(descendants(card).some(node => node.tagName === 'button' && node.textContent === 'أضف للسلة'));
});

test('both "شوف القائمة" links lead to the menu section', () => {
  const links = anchors(html).filter(link => link.label.includes('شوف القائمة'));
  assert.equal(links.length, 2);
  assert.ok(links.every(link => link.href === '#menu'));
  assert.match(html, /id="menu"/);
});

test('Arabic search handles diacritics and shows clear no-results feedback', () => {
  const app = makeApp();
  app.ids['product-search'].value = 'بَسْطَرْمَة';
  app.ids['product-search'].listeners.input();
  let cards = descendants(app.ids['menu-products']).filter(node => node.tagName === 'article');
  assert.equal(cards.length, 1);
  assert.match(cards[0].textContent, /بيض بسطرمة/);
  app.ids['product-search'].value = '<img src=x onerror=alert(1)>';
  app.ids['product-search'].listeners.input();
  cards = descendants(app.ids['menu-products']).filter(node => node.tagName === 'article');
  assert.equal(cards.length, 0);
  assert.equal(app.ids['search-status'].textContent, 'لا توجد منتجات مطابقة في القائمة.');
});

test('rapid repeated order-button activations update quantity and totals accurately', () => {
  const app = makeApp();
  const card = descendants(app.ids['menu-products']).find(node => node.tagName === 'article' && node.textContent.includes('فول سادة'));
  const button = descendants(card).find(node => node.tagName === 'button');
  for (let i = 0; i < 25; i++) button.listeners.click();
  assert.equal(app.ids['cart-count'].textContent, '٢٥');
  assert.match(app.ids['cart-panel'].textContent, /الكمية: ٢٥/);
  assert.match(app.ids['cart-panel'].textContent, /الإجمالي النهائي: ٢٥٠ جنيه/);
});

test('adding all products produces the expected total and WhatsApp order URL', () => {
  const app = makeApp();
  const cards = descendants(app.ids['menu-products']).filter(node => node.tagName === 'article');
  const data = menuData();
  const expected = data.flatMap(category => category.products).reduce((sum, item) => sum + item.price, 0);
  for (const card of cards) descendants(card).find(node => node.tagName === 'button').listeners.click();
  assert.equal(app.ids['cart-count'].textContent, '٦٣');
  assert.ok(app.ids['cart-panel'].textContent.includes(`الإجمالي النهائي: ${String(expected).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d])} جنيه`));
  const order = descendants(app.ids['cart-panel']).find(node => node.tagName === 'a');
  assert.ok(order);
  assert.equal(order.target, '_blank');
  assert.match(order.rel, /noopener/);
  const url = new URL(order.href);
  assert.equal(url.hostname, 'wa.me');
  assert.match(url.searchParams.get('text'), new RegExp(`الإجمالي: ${expected} جنيه`));
});

test('cart toggle opens and closes; an empty cart cannot create an order link', () => {
  const app = makeApp();
  assert.equal(app.ids['cart-panel'].textContent, 'السلة فارغة.');
  assert.equal(descendants(app.ids['cart-panel']).some(node => node.tagName === 'a'), false);
  app.ids['cart-toggle'].listeners.click();
  assert.equal(app.ids['cart-panel'].hidden, false);
  app.ids['cart-toggle'].listeners.click();
  assert.equal(app.ids['cart-panel'].hidden, true);
});

test('contact buttons point to the configured phone and WhatsApp numbers', () => {
  const links = anchors(html);
  const phones = links.filter(link => link.href?.startsWith('tel:'));
  const whatsapp = links.filter(link => link.href?.startsWith('https://wa.me/'));
  assert.equal(phones.length, 2);
  assert.equal(whatsapp.length, 2);
  assert.ok(whatsapp.every(link => link.targetBlank && /noopener/.test(link.rel) && link.href === 'https://wa.me/201114939753'));
  assert.doesNotMatch(html, /https:\/\/wa\.me\/(?!201114939753)\d+/);
});

test('all page links are non-empty and new tabs use noopener', () => {
  const links = [...anchors(html), ...anchors(credits)];
  assert.ok(links.length > 50);
  for (const link of links) {
    assert.ok(link.href, `empty link: ${link.label}`);
    assert.ok(/^(#|\/|https?:\/\/|tel:)/.test(link.href), `unexpected URL scheme: ${link.href}`);
    if (link.targetBlank) assert.match(link.rel, /noopener/);
  }
});

test('mobile breakpoints and Arabic RTL declarations are present', () => {
  assert.match(html, /lang="ar" dir="rtl"/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /@media\s*\(max-width:\s*390px\)/);
});

test('no admin panel, login form, or order form exists in the current pages', () => {
  assert.doesNotMatch(html + credits, /id="(?:admin|login|order-form)"|<form\b/i);
  assert.doesNotMatch(html, /href="\/admin/);
});

test('cart state survives a page refresh using local storage', () => {
  const first = makeApp();
  const card = descendants(first.ids['menu-products']).find(node => node.tagName === 'article');
  descendants(card).find(node => node.tagName === 'button').listeners.click();
  assert.notEqual(first.ids['cart-count'].textContent, '٠');
  const afterReload = makeApp(first.storage);
  assert.equal(afterReload.ids['cart-count'].textContent, '١');
  assert.match(afterReload.ids['cart-panel'].textContent, /الكمية: ١/);
});

test('all same-origin pages and primary assets are reachable from the running server', async () => {
  for (const route of ['/', '/index.html', '/image-credits.html', '/style.css', '/menu.js', '/images/wesh-elsaad-logo.png']) {
    const response = await fetch(new URL(route, baseUrl));
    assert.equal(response.status, 200, route);
  }
});

test('cart quantity controls update totals and removal clears the item', () => {
  const app = makeApp();
  const card = descendants(app.ids['menu-products']).find(node => node.tagName === 'article' && node.textContent.includes('بطاطس جمبري'));
  descendants(card).find(node => node.tagName === 'button').listeners.click();
  const controls = () => descendants(app.ids['cart-panel']).filter(node => node.tagName === 'button' && (node.className.includes('cart-quantity-button') || node.className.includes('cart-remove-button')));
  assert.deepEqual(controls().map(button => button.textContent), ['+', '−', 'حذف']);
  controls()[0].listeners.click();
  assert.match(app.ids['cart-panel'].textContent, /الكمية: ٢/);
  assert.match(app.ids['cart-panel'].textContent, /الإجمالي: ٢٠ جنيه/);
  controls()[1].listeners.click();
  assert.match(app.ids['cart-panel'].textContent, /الكمية: ١/);
  controls()[2].listeners.click();
  assert.equal(app.ids['cart-panel'].textContent, 'السلة فارغة.');
});

test('delivery selector contains only the four gates and address placeholder asks for building details', () => {
  const app = makeApp();
  const card = descendants(app.ids['menu-products']).find(node => node.tagName === 'article' && node.textContent.includes('بطاطس جمبري'));
  descendants(card).find(node => node.tagName === 'button').listeners.click();
  const nodes = descendants(app.ids['cart-panel']);
  const select = nodes.find(node => node.id === 'hadayek-area');
  assert.equal(select.children.length, 5);
  assert.equal(select.children[0].textContent, '-- اختر البوابة في حدائق الأهرام --');
  assert.deepEqual(select.children.slice(1).map(option => option.value), ['البوابة الأولى (خوفو)', 'البوابة الثانية (خفرع)', 'البوابة الثالثة (منقرع)', 'البوابة الرابعة']);
  const details = nodes.find(node => node.id === 'hadayek-details');
  assert.equal(details.placeholder, 'اكتب المنطقة (أ، ب، ج...) ورقم العمارة والدور والشقة');
});
test('delivery area selector is inside the cart and included once in the WhatsApp order', () => {
  const app = makeApp();
  const card = descendants(app.ids['menu-products']).find(node => node.tagName === 'article' && node.textContent.includes('بطاطس جمبري'));
  descendants(card).find(node => node.tagName === 'button').listeners.click();
  const select = descendants(app.ids['cart-panel']).find(node => node.id === 'hadayek-area');
  assert.ok(select);
  select.value = 'البوابة الثانية (خفرع)'; select.listeners.change();
  const confirm = descendants(app.ids['cart-panel']).find(node => node.tagName === 'button' && node.textContent === 'تحديد');
  confirm.listeners.click();
  assert.ok(app.ids['cart-panel'].textContent.includes('تم التحديد لهذا الطلب فقط: حدائق الأهرام - البوابة الثانية (خفرع)'));
  const order = descendants(app.ids['cart-panel']).find(node => node.tagName === 'a');
  order.listeners.click();
  assert.ok(new URL(order.href).searchParams.get('text').includes('العنوان: حدائق الأهرام - البوابة الثانية (خفرع)'));
  order.listeners.click();
  assert.match(new URL(order.href).searchParams.get('text'), /العنوان: حدائق الأهرام$/);
  assert.ok(!new URL(order.href).searchParams.get('text').includes('البوابة الثانية (خفرع)'));
});
test('detailed address can be shown, edited, and included in a one-time cart message', () => {
  const app = makeApp();
  const card = descendants(app.ids['menu-products']).find(node => node.tagName === 'article' && node.textContent.includes('بطاطس جمبري'));
  descendants(card).find(node => node.tagName === 'button').listeners.click();
  const nodes = descendants(app.ids['cart-panel']);
  const detailsWrap = nodes.find(node => node.id === 'detailed-address-wrap');
  const details = nodes.find(node => node.id === 'hadayek-details');
  const select = nodes.find(node => node.id === 'hadayek-area');
  const buttons = nodes.filter(node => node.tagName === 'button');
  const detailsToggle = buttons.find(node => node.textContent === 'العنوان بالتفصيل');
  assert.equal(detailsWrap.hidden, true);
  detailsToggle.listeners.click(); assert.equal(detailsWrap.hidden, false);
  details.value = 'شارع النصر، عمارة ١٢، الدور الثاني'; details.listeners.input();
  select.value = 'البوابة الثانية (خفرع)'; select.listeners.change();
  buttons.find(node => node.textContent === 'تحديد').listeners.click();
  const order = nodes.find(node => node.tagName === 'a'); order.listeners.click();
  const message = new URL(order.href).searchParams.get('text');
  assert.ok(message.includes('حدائق الأهرام - البوابة الثانية (خفرع) | العنوان بالتفصيل: شارع النصر، عمارة ١٢، الدور الثاني'));
  assert.ok([...app.storage.values()].every(value => !String(value).includes('شارع النصر')));
  order.listeners.click();
  assert.doesNotMatch(new URL(order.href).searchParams.get('text'), /شارع النصر/);
});
test('adding a product does not open WhatsApp; checkout targets the requested number with itemized totals', () => {
  const app = makeApp();
  const cards = descendants(app.ids['menu-products']).filter(node => node.tagName === 'article');
  for (const phrase of ['بطاطس جمبري', 'فول زيت حار']) {
    const card = cards.find(node => node.textContent.includes(phrase));
    descendants(card).find(node => node.tagName === 'button').listeners.click();
  }
  const order = descendants(app.ids['cart-panel']).find(node => node.tagName === 'a');
  const url = new URL(order.href);
  assert.equal(url.pathname, '/201114939753');
  assert.match(url.searchParams.get('text'), /أريد طلب:\n- بطاطس جمبري × 1 — 10 جنيه\n- فول زيت حار × 1 — 10 جنيه\n\nالإجمالي: 20 جنيه/);
  assert.equal(order.target, '_blank');
  assert.match(order.rel, /noopener/);
});

test.todo('external WhatsApp failure and interrupted network show a recoverable error');
test.todo('mobile layouts are rendered and visually checked in a browser at narrow, standard, and wide phone widths');

test('search filters products across the other catalogue categories too', () => {
  const app = makeApp();
  app.ids['product-search'].value = 'علبة بابا غنوج كبير';
  app.ids['product-search'].listeners.input();
  const cards = descendants(app.ids['menu-products']).filter(node => node.tagName === 'article');
  assert.equal(cards.length, 1);
  assert.match(cards[0].textContent, /علبة بابا غنوج كبير/);
});

test('admin and order API routes are not present on the current static server', async () => {
  for (const route of ['/admin', '/api/order', '/api/orders/1', '/api/cart', '/api/products', '/api/admin', '/upload', '/server.js', '/package.json', '/.gitignore', '/APPSEC_REPORT.md']) {
    const response = await fetch(new URL(route, baseUrl));
    assert.equal(response.status, 404, route);
  }
});

function rawRequest(route, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(new URL(route, baseUrl), { method, headers }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
    });
    request.on('error', reject);
    if (body !== undefined) request.write(body);
    request.end();
  });
}

test('server accepts configured hosts and rejects Host header spoofing', async () => {
  assert.equal((await rawRequest('/', { headers: { host: 'localhost:8080' } })).status, 200);
  const spoofed = await rawRequest('/', { headers: { host: 'attacker.example' } });
  assert.equal(spoofed.status, 400);
  assert.equal(spoofed.text, 'Bad request');
  assert.equal(spoofed.headers.location, undefined);
  const forwarded = await rawRequest('/', { headers: { host: 'localhost:8080', 'x-forwarded-host': 'attacker.example' } });
  assert.equal(forwarded.status, 200, 'untrusted forwarded host is ignored');
});

test('server rejects request bodies because no endpoint accepts client data', async () => {
  const result = await rawRequest('/', { headers: { host: 'localhost:8080', 'content-length': '5' }, body: 'hello' });
  assert.equal(result.status, 413);
  assert.equal(result.text, 'Request body not supported');
  const chunked = await rawRequest('/', { headers: { host: 'localhost:8080', 'transfer-encoding': 'chunked' }, body: 'x' });
  assert.equal(chunked.status, 413);
  const tamperedOrder = await rawRequest('/api/order', { method: 'POST', headers: { host: 'localhost:8080', 'content-type': 'application/json' }, body: '{"productId":"unknown","price":-1,"quantity":0}' });
  assert.equal(tamperedOrder.status, 413, 'there is no endpoint that accepts client prices or product IDs');
});


test('environment and backup secret patterns are ignored', () => {
  const ignore = fs.readFileSync(path.join(project, '.gitignore'), 'utf8');
  for (const pattern of ['.env\n', '.env.*\n', '!.env.example\n', '*.pem\n', '*.key\n', '*.db\n', '*.sqlite\n', '*.sqlite3\n', '*.bak\n', 'backups/\n']) assert.ok(ignore.includes(pattern), 'missing ignore rule: ' + pattern.trim());
});


test('HTTP security headers are present; HSTS and CORS are not enabled on local HTTP', async () => {
  const response = await fetch(new URL('/', baseUrl));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(response.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  assert.equal(response.headers.get('strict-transport-security'), null);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal(response.headers.get('server'), null);
});

test('page resource URLs do not use insecure HTTP subresources', () => {
  const resourceTags = [...html.matchAll(/<(?:img|script|link)\b[^>]*>/gi)].map(match => match[0]);
  for (const tag of resourceTags) assert.doesNotMatch(tag, /(?:src|href)="http:\/\//i);
  assert.doesNotMatch(css, /url\(\s*['"]?http:\/\//i);
  const serverSource = fs.readFileSync(path.join(project, 'server.js'), 'utf8');
  assert.match(serverSource, /minVersion:\s*'TLSv1\.2'/);
  assert.match(serverSource, /WESH_BIND_HOST \|\| '0\.0\.0\.0'/);
});

test('HSTS cannot be enabled while the server is still in HTTP-only mode', () => {
  const result = spawnSync(process.execPath, ['server.js'], { env: { ...process.env, WESH_HSTS_ENABLED: '1', WESH_TLS_KEY_PATH: '', WESH_TLS_CERT_PATH: '' }, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /HSTS.*HTTPS/);
});

test.todo('trusted-certificate HTTPS handshake, TLS 1.2/1.3 negotiation, and HTTP-to-HTTPS redirect on a public domain (no domain or certificate is configured)');

test('configuration, backups, and directory indexes are not served publicly', async () => {
  for (const route of ['/.env', '/.gitignore', '/backups/archive.tar.gz', '/images/']) {
    const response = await fetch(new URL(route, baseUrl));
    assert.equal(response.status, 404, route);
  }
});
