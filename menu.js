'use strict';

const menu = [
  { name: 'السندوتشات', products: [
    ['فول سادة',10], ['فول بالبيض',15], ['بطاطس',10], ['بطاطس بالبيض',15], ['طعمية',10],
    ['طعمية بالبيض',15], ['طعمية كيري',15], ['بيض أومليت',15], ['بيض بسطرمة',20],
    ['فول مع طعمية',12], ['مسقعة',10], ['شكشوكة',10], ['جبنة',10], ['بطاطس مهروسة',10], ['بانيه',10],
    ['بابا غنوج',10], ['قرنبيط',10], ['عجة فرنساوي',10], ['بيض مسلوق',10]
  ]},
  { name: 'البطاطس', products: [
    ['بطاطس جمبري',10], ['بطاطس كاتشب',12], ['بطاطس مهروسة شيدر',15], ['بطاطس على طعمية',12],
    ['بطاطس شيدر',15], ['بطاطس باذنجان',12], ['بطاطس شيبسي',10], ['بطاطس صوابع',10],
    ['بطاطس مهروسة',10], ['بطاطس بالتومية',20]
  ]},
  { name: 'الفول', products: [
    ['فول سمنة البلدي',15], ['فول زيت حار',10], ['فول زيت زيتون',10], ['فول بالفلفل الحار',10]
  ]},
  { name: 'الطعمية', products: [
    ['طعمية على بطاطس',12], ['طعمية مكس جبنة',15]
  ]},
  { name: 'الطعمية بالقطعة', products: [
    ['طعمية كفتة',3], ['قرص طعمية سادة',2], ['قرص طعمية محشية',5], ['قرص طعمية كيري',10], ['قرص طعمية سمسم',5]
  ]},
  { name: 'الوجبات', description: 'فول، سلطة، مخلل، عيش', products: [['طلب كامل',30]] },
  { name: 'الأطباق والسلطات', products: [
    ['طبق مسقعة',10], ['طبق شكشوكة',10], ['طبق جبنة بالطماطم',10], ['طبق بابا غنوج',10],
    ['طبق بيض',10], ['طبق باذنجان بالدقة',10], ['طبق باذنجان مخلل',10], ['طبق مخلل',10],
    ['طبق عجة فرنساوي',10], ['طبق فريت',10], ['طبق سلطة',5]
  ]},
  { name: 'السلطات والمخللات', products: [ ['طبق مخلل بلدي',10], ['سلطة بلدي',10] ] },
  { name: 'العلب', products: [
    ['علبة فول إسكندراني',20], ['علبة فول مدمس صغير',15], ['علبة فول مدمس كبير',25], ['علبة مسقعة صغير',15],
    ['علبة مسقعة كبير',25], ['علبة بطاطس صغير',15], ['علبة بطاطس كبير',25],
    ['علبة بابا غنوج صغير',15], ['علبة بابا غنوج كبير',25]
  ]}
].map(category => ({
  name: category.name,
  description: category.description,
  products: category.products.map(([name, price]) => ({ name, price }))
}));

const digits = value => String(value).replace(/\d/g, digit => '٠١٢٣٤٥٦٧٨٩'[digit]);
const host = document.getElementById('menu-products');
const search = document.getElementById('product-search');
const status = document.getElementById('search-status');
const count = document.getElementById('cart-count');
const panel = document.getElementById('cart-panel');
const phone = '201114939753';
let currentOrderAddress = '';
let selectedAreaValue = '';
let selectedAddressDetails = '';
let detailsVisible = false;
const deliveryAreas = ['البوابة الأولى (خوفو)', 'البوابة الثانية (خفرع)', 'البوابة الثالثة (منقرع)', 'البوابة الرابعة'];
const storageKey = 'wesh-elsaad-cart-v1';
const productsByName = new Map(menu.flatMap(category => category.products.map(product => [product.name, product])));
const cart = loadCart();
const normalize = value => value.toLocaleLowerCase('ar').replace(/[\u064B-\u065F\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').trim();

function loadCart() {
  const restored = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (!Array.isArray(saved)) return restored;
    for (const item of saved) {
      const product = productsByName.get(item?.name);
      if (product && Number.isSafeInteger(item.quantity) && item.quantity > 0) {
        restored.set(product.name, { product, quantity: item.quantity });
      }
    }
  } catch { /* Storage may be unavailable or contain invalid data. */ }
  return restored;
}

function saveCart() {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...cart.values()].map(({ product, quantity }) => ({ name: product.name, quantity }))));
  } catch { /* Keep the in-memory cart usable when storage is unavailable. */ }
}

function makeCartButton(label, className, onClick, ariaLabel) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.setAttribute('aria-label', ariaLabel);
  button.addEventListener('click', onClick);
  return button;
}
function cardFor(product) {
  const card = document.createElement('article');
  card.className = 'product-card';
  const info = document.createElement('div'); info.className = 'product-info';
  const title = document.createElement('h4'); title.textContent = product.name; info.append(title);
  const bottom = document.createElement('div'); bottom.className = 'product-bottom';
  const price = document.createElement('span'); price.className = 'price';
  price.textContent = `${digits(product.price)} `;
  const currency = document.createElement('small'); currency.textContent = 'جنيه'; price.append(currency);
  const add = document.createElement('button'); add.className = 'button order-button'; add.type = 'button'; add.textContent = 'أضف للسلة';
  add.addEventListener('click', () => {
    const key = product.name;
    cart.set(key, { product, quantity: (cart.get(key)?.quantity || 0) + 1 });
    renderCart();
  });
  bottom.append(price, add); info.append(bottom); card.append(info); return card;
}

function render() {
  const query = normalize(search.value);
  host.replaceChildren(); let found = 0;
  for (const section of menu) {
    const products = section.products.filter(product => !query || normalize(product.name).includes(query));
    if (!products.length) continue;
    found += products.length;
    const sectionElement = document.createElement('section'); sectionElement.className = 'menu-category';
    const heading = document.createElement('h3'); heading.textContent = section.name; sectionElement.append(heading);
    if (section.description && !query) { const description = document.createElement('p'); description.className = 'product-desc'; description.textContent = section.description; sectionElement.append(description); }
    const grid = document.createElement('div'); grid.className = 'products';
    for (const product of products) grid.append(cardFor(product));
    sectionElement.append(grid); host.append(sectionElement);
  }
  status.textContent = query && !found ? 'لا توجد منتجات مطابقة في القائمة.' : query ? `نتائج البحث: ${digits(found)} منتج` : '';
}

function renderCart() {
  const items = [...cart.values()];
  const total = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  count.textContent = digits(items.reduce((sum, item) => sum + item.quantity, 0));
  panel.replaceChildren();
  saveCart();
  if (!items.length) { panel.textContent = 'السلة فارغة.'; return; }
  const list = document.createElement('ul');
  for (const item of items) {
    const lineTotal = item.product.price * item.quantity;
    const li = document.createElement('li'); li.className = 'cart-item';
    const label = document.createElement('span');
    label.textContent = item.product.name + ' — سعر الوحدة: ' + digits(item.product.price) + ' جنيه — الكمية: ' + digits(item.quantity) + ' — الإجمالي: ' + digits(lineTotal) + ' جنيه';
    const controls = document.createElement('div'); controls.className = 'cart-controls';
    controls.append(makeCartButton('+', 'button cart-quantity-button', () => changeQuantity(item.product.name, 1), 'زيادة كمية ' + item.product.name), makeCartButton('−', 'button cart-quantity-button', () => changeQuantity(item.product.name, -1), 'تقليل كمية ' + item.product.name), makeCartButton('حذف', 'button cart-remove-button', () => removeFromCart(item.product.name), 'حذف ' + item.product.name + ' من السلة'));
    li.append(label, controls); list.append(li);
  }
  panel.append(list);
  const addressBox = document.createElement('section'); addressBox.id = 'hadayek-box'; addressBox.className = 'cart-address-box'; addressBox.dir = 'rtl';
  const addressLabel = document.createElement('label'); addressLabel.htmlFor = 'hadayek-area'; addressLabel.textContent = 'المنطقة (حدائق الأهرام):'; addressBox.append(addressLabel);
  const areaRow = document.createElement('div'); areaRow.className = 'cart-area-row';
  const areaSelect = document.createElement('select'); areaSelect.id = 'hadayek-area'; areaSelect.className = 'cart-area-select';
  const emptyOption = document.createElement('option'); emptyOption.value = ''; emptyOption.textContent = '-- اختر البوابة في حدائق الأهرام --'; areaSelect.append(emptyOption);
  for (const area of deliveryAreas) { const option = document.createElement('option'); option.value = area; option.textContent = area; areaSelect.append(option); }
  areaSelect.value = selectedAreaValue;
  const detailsToggle = document.createElement('button'); detailsToggle.type = 'button'; detailsToggle.className = 'cart-details-toggle'; detailsToggle.textContent = 'العنوان بالتفصيل';
  const detailsWrap = document.createElement('div'); detailsWrap.id = 'detailed-address-wrap'; detailsWrap.className = 'cart-detailed-address'; detailsWrap.hidden = !detailsVisible;
  const detailsInput = document.createElement('input'); detailsInput.type = 'text'; detailsInput.id = 'hadayek-details'; detailsInput.className = 'cart-details-input'; detailsInput.placeholder = 'اكتب المنطقة (أ، ب، ج...) ورقم العمارة والدور والشقة'; detailsInput.value = selectedAddressDetails; detailsWrap.append(detailsInput);
  detailsToggle.addEventListener('click', () => { detailsVisible = !detailsVisible; detailsWrap.hidden = !detailsVisible; if (detailsVisible && detailsInput.focus) detailsInput.focus(); });
  const areaStatus = document.createElement('div'); areaStatus.id = 'hadayek-status'; areaStatus.className = 'cart-area-status'; areaStatus.setAttribute('aria-live', 'polite');
  if (currentOrderAddress) areaStatus.textContent = 'تم التحديد لهذا الطلب فقط: ' + currentOrderAddress;
  areaSelect.addEventListener('change', () => { selectedAreaValue = areaSelect.value.trim(); currentOrderAddress = ''; areaStatus.textContent = selectedAreaValue ? 'اضغط (تحديد) لتأكيد المنطقة والعنوان لهذا الطلب.' : ''; });
  detailsInput.addEventListener('input', () => { selectedAddressDetails = detailsInput.value.trim(); currentOrderAddress = ''; areaStatus.textContent = 'اضغط (تحديد) لتأكيد المنطقة والعنوان لهذا الطلب.'; });
  const confirmArea = document.createElement('button'); confirmArea.type = 'button'; confirmArea.className = 'button cart-area-confirm'; confirmArea.textContent = 'تحديد';
  confirmArea.addEventListener('click', () => { const chosen = areaSelect.value.trim(); if (!chosen) { currentOrderAddress = ''; areaStatus.textContent = 'من فضلك اختر بوابة من حدائق الأهرام أولاً.'; return; } currentOrderAddress = buildFullAddress(chosen, detailsInput.value.trim()); areaStatus.textContent = 'تم التحديد لهذا الطلب فقط: ' + currentOrderAddress; });
  areaRow.append(areaSelect, confirmArea); detailsToggle.className += ' cart-area-details-toggle'; addressBox.append(areaRow, detailsToggle, detailsWrap, areaStatus); panel.append(addressBox);
  const totalLine = document.createElement('p'); totalLine.textContent = 'الإجمالي النهائي: ' + digits(total) + ' جنيه'; panel.append(totalLine);
  const order = document.createElement('a'); order.className = 'button cart-order-button'; order.textContent = 'اطلب الآن';
  const orderArea = currentOrderAddress || buildFullAddress(selectedAreaValue, selectedAddressDetails);
  order.href = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(buildOrderMessage(items, total, orderArea));
  order.target = '_blank'; order.rel = 'noopener noreferrer';
  order.addEventListener('click', () => {
    const area = consumeOneTimeOrderArea();
    const currentItems = [...cart.values()];
    const currentTotal = currentItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
    order.href = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(buildOrderMessage(currentItems, currentTotal, area));
    const select = document.getElementById('hadayek-area'); if (select) select.value = '';
    const details = document.getElementById('hadayek-details'); if (details) details.value = '';
    const detailsWrap = document.getElementById('detailed-address-wrap'); if (detailsWrap) detailsWrap.hidden = true;
    const status = document.getElementById('hadayek-status'); if (status) status.textContent = '';
    detailsVisible = false;
  });
  panel.append(order);
}

function buildFullAddress(areaValue, detailsValue) {
  const cleanArea = areaValue ? 'حدائق الأهرام - ' + areaValue : 'حدائق الأهرام';
  return detailsValue ? cleanArea + ' | العنوان بالتفصيل: ' + detailsValue : cleanArea;
}

function buildOrderMessage(items, total, address) {
  const messageLines = items.map(item => '- ' + item.product.name + ' × ' + item.quantity + ' — ' + (item.product.price * item.quantity) + ' جنيه');
  return 'أريد طلب:' + String.fromCharCode(10) + messageLines.join(String.fromCharCode(10)) + String.fromCharCode(10, 10) + 'الإجمالي: ' + total + ' جنيه' + String.fromCharCode(10, 10) + 'العنوان: ' + address;
}

function consumeOneTimeOrderArea() {
  const select = document.getElementById('hadayek-area');
  const details = document.getElementById('hadayek-details');
  const status = document.getElementById('hadayek-status');
  const chosenArea = select ? select.value.trim() : selectedAreaValue;
  const chosenDetails = details ? details.value.trim() : selectedAddressDetails;
  const fallbackAddress = buildFullAddress(chosenArea, chosenDetails);
  const finalAddress = currentOrderAddress || fallbackAddress;
  currentOrderAddress = ''; selectedAreaValue = ''; selectedAddressDetails = ''; detailsVisible = false;
  if (select) select.value = '';
  if (details) details.value = '';
  const detailsWrap = document.getElementById('detailed-address-wrap'); if (detailsWrap) detailsWrap.hidden = true;
  if (status) status.textContent = '';
  return finalAddress;
}
function changeQuantity(name, amount) {
  const item = cart.get(name);
  if (!item) return;
  const quantity = item.quantity + amount;
  if (quantity <= 0) cart.delete(name);
  else cart.set(name, { ...item, quantity });
  renderCart();
}

function removeFromCart(name) {
  cart.delete(name);
  renderCart();
}
search.addEventListener('input', render);
document.getElementById('cart-toggle').addEventListener('click', () => { panel.hidden = !panel.hidden; });
render(); renderCart();
