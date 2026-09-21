      /* ══════════════════════════════════════════════════════
         CONFIG
      ══════════════════════════════════════════════════════ */
      const SUPABASE_URL = window.SUPABASE_URL;
      const SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY;
      const PAGE_LOAD_TIME = Date.now(); // used for bot timing check
      // getInitialData is provided by supabase-client.js
      const CART_KEY = "bybens_cart";
      let _deliveryPrices = [];

      function getDeliveryCost() {
        if (selectedWilayaCode && _deliveryPrices.length) {
          const wilayaName = WILAYAS[selectedWilayaCode]
            ? WILAYAS[selectedWilayaCode].name.trim().toLowerCase()
            : "";
          const code = selectedWilayaCode.replace(/^0+/, "");
          const row = _deliveryPrices.find((d) => {
            const stored = d.wilaya.trim().toLowerCase();
            return (
              stored === wilayaName ||
              stored === code ||
              stored === selectedWilayaCode ||
              stored.includes(wilayaName) ||
              wilayaName.includes(stored)
            );
          });
          if (row) return { home: row.homePrice, office: row.officePrice };
        }
        return { home: 0, office: 0 };
      }

      let selectedDelivery = "home";
      let selectedWilayaCode = "";
      let selectedCommuneName = "";
      let selectedCodeStopdesk = "";
      let _allProducts = [];
      let _allCategories = [];
      let _allSubCategories = [];
      let _allSubSubCategories = [];
      let _bundleId = null;
      let _topSoldIds = [];
      let _storeSettings = {};
      const dropdownState = { wilaya: false, commune: false };

      function isFreeDelivery(subtotal, items) {
        if (_storeSettings.all_free_delivery === "true") return true;
        if (items && items.some(i => i.freeDelivery)) return true;
        const threshold = parseFloat(_storeSettings.free_delivery_threshold);
        if (!isNaN(threshold) && threshold > 0 && subtotal >= threshold) return true;
        return false;
      }

      function computeTopSoldIds(orders, prods) {
        const qty = {};
        orders.forEach(o => (o.items || []).forEach(it => {
          const name = (it.name || '').split(' (')[0].trim().toLowerCase();
          if (name) qty[name] = (qty[name] || 0) + (Number(it.qty) || 1);
        }));
        const top3 = Object.entries(qty).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([n])=>n);
        const ids = [];
        top3.forEach(name => { const p = prods.find(x=>x.name.toLowerCase().trim()===name); if(p&&!ids.includes(p.id))ids.push(p.id); });
        return ids;
      }

      function computeBadge(p, bundleId, topSoldIds) {
        if (Number(p.stock) <= 0) return { type:'oos', label:'OUT OF STOCK' };
        if (topSoldIds && topSoldIds.includes(p.id)) return { type:'hot', label:'HOT' };
        if (bundleId && p.id === bundleId) return { type:'bundle', label:'BUNDLE' };
        if (p.createdAt) { const c=new Date(p.createdAt),n=new Date(); if(c.toDateString()===n.toDateString()) return { type:'new', label:'NEW' }; }
        const disc = p.discount || 0;
        if (disc > 0) return { type:'promo', label:'PROMO' };
        return null;
      }

      /* ══════════════════════════════════════════════════════
         CART HELPERS
      ══════════════════════════════════════════════════════ */
      function cartGet() {
        try {
          return JSON.parse(localStorage.getItem(CART_KEY)) || [];
        } catch {
          return [];
        }
      }
      function cartSave(items) {
        localStorage.setItem(CART_KEY, JSON.stringify(items));
      }
      function cartCount() {
        return cartGet().reduce((s, i) => s + i.qty, 0);
      }
      function cartUpdateBadge() {
        const n = cartCount();
        const b = document.getElementById("cartBadge");
        if (!b) return;
        b.textContent = n;
        b.style.display = n === 0 ? "none" : "";
      }

      /* ══════════════════════════════════════════════════════
         CHECKOUT ITEMS RENDERING
      ══════════════════════════════════════════════════════ */
      function renderCheckoutItems() {
        const items = cartGet();
        const list = document.getElementById("checkoutItemsList");
        if (!list) return;

        if (!items.length) {
          list.innerHTML = `
            <div class="checkout-empty-state">
              <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2">
                <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
                <line x1="3" y1="6" x2="21" y2="6"/>
                <path d="M16 10a4 4 0 0 1-8 0"/>
              </svg>
              <p data-i18n="checkout.empty">Your cart is empty</p>
              <a href="/products" data-i18n="checkout.goShop">Continue Shopping</a>
            </div>`;
          // apply current lang translations
          const t = i18n[currentLang] || i18n.en;
          list.querySelectorAll("[data-i18n]").forEach((el) => {
            const key = el.getAttribute("data-i18n");
            if (t[key]) el.textContent = t[key];
          });
          updateOrderSummary();
          return;
        }

        const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);

        list.innerHTML =
          items
            .map(
              (item, idx) => `
          <div class="checkout-item">
            <div class="checkout-item-img">
              ${item.imageUrl ? `<img src="${Array.isArray(item.imageUrl) ? item.imageUrl[0] : item.imageUrl}" alt="${item.name}">` : `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--gray-400)" stroke-width="1.2"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/></svg>`}
            </div>
            <div class="checkout-item-info">
              <div class="checkout-item-name">${(()=>{ const _p = _allProducts.find(p => p.id === (item.productId || item.id)); return _p ? prodName(_p) : item.name; })()}</div>
              ${(()=>{
                const product = _allProducts.find(p => p.id === (item.productId || item.id));
                const flavors = product ? parseField(product.flavors) : [];
                const variants = product ? parseField(product.variants) : [];
                const flavorObjs = flavors.map(f => typeof f === 'object' ? { name: f.name || f.nameEn || '', nameEn: f.nameEn || f.name || '', nameFr: f.nameFr || '', qty: f.qty || 0 } : { name: String(f), nameEn: String(f), nameFr: '', qty: 0 }).filter(fo => fo.name);
                // Find currently selected variant index using English label (stored key)
                const variantLabels = variants.map(v => typeof v === 'object' ? (v.weight ? `${v.weight}${v.unit||''}` : v.labelEn || v.label || v.name || '') : String(v));
                const selectedVariantIdx = Math.max(0, variantLabels.indexOf(item.variant));
                const selectedVariant = variants[selectedVariantIdx];
                // Determine if variant has flavorStock
                const hasFlavorStock = selectedVariant && typeof selectedVariant === 'object' && selectedVariant.flavorStock !== undefined;
                const hasOldQty = !hasFlavorStock && flavorObjs.some(fo => fo.qty > 0);
                const isFlavorOOS = (fo) => {
                  if (hasFlavorStock) return selectedVariant.flavorStock[fo.name] !== undefined && selectedVariant.flavorStock[fo.name] <= 0;
                  if (hasOldQty) return fo.qty <= 0;
                  return false;
                };
                // Filter variants with any stock
                const isVariantOOS = (v, i) => {
                  if (typeof v !== 'object') return false;
                  if (v.flavorStock) return Object.values(v.flavorStock).every(qty => Number(qty) <= 0);
                  if (v.stock !== undefined) return Number(v.stock) <= 0; // Check variant's own stock
                  return false;
                };

                let html = '';
                // Show flavor dropdown if there's more than one flavor, even if some are OOS
                if (flavorObjs.length > 1) {
                  html += '<div class="checkout-item-selects">';
                  html += `<select class="checkout-item-select" onchange="checkoutChangeFlavor(${idx}, this.value)" ${flavorObjs.filter(fo => !isFlavorOOS(fo)).length === 0 ? 'disabled' : ''}>`;
                  flavorObjs.forEach(fo => {
                    const oos = isFlavorOOS(fo);
                    html += `<option value="${fo.name}" ${item.flavor===fo.name?'selected':''} ${oos ? 'disabled' : ''}>${shadeName(fo)}${oos ? ' (OOS)' : ''}</option>`;
                  });
                  html += '</select>';
                }
                // Show variant dropdown if there's more than one variant, even if some are OOS
                if (variants.length > 1) {
                  if (html === '') html += '<div class="checkout-item-selects">'; // Start div if not already started by flavors
                  html += `<select class="checkout-item-select" onchange="checkoutChangeVariant(${idx}, this.options[this.selectedIndex].dataset.origIdx)" ${variants.filter((v,i) => !isVariantOOS(v,i)).length === 0 ? 'disabled' : ''}>`;
                  variants.forEach((v, i) => {
                    const label = varLabel(v, i);
                    const englishLabel = typeof v === 'object' ? (v.weight ? `${v.weight}${v.unit||''}` : v.labelEn || v.label || v.name || '') : String(v);
                    const oos = isVariantOOS(v, i);
                    html += `<option value="${i}" data-orig-idx="${i}" ${item.variant===englishLabel?'selected':''} ${oos ? 'disabled' : ''}>${label}${oos ? ' (OOS)' : ''}</option>`;
                  });
                    html += '</select>';
                  }
                if (html !== '') html += '</div>'; // Close div if it was opened
                else { // If no dropdowns, fallback to meta parts
                  const metaParts = [item.flavor, item.variant].filter(Boolean);
                  if (metaParts.length) html = `<div class="checkout-item-meta">${metaParts.join(' · ')}</div>`;
                }
                return html;
              })()}
              <div class="checkout-item-bot">
                <div class="qty-stepper">
                  <button class="qty-btn" onclick="checkoutChangeQty(${idx}, -1)">&#8722;</button>
                  <span class="qty-value">${item.qty}</span>
                  <button class="qty-btn" onclick="checkoutChangeQty(${idx}, 1)">+</button>
                </div>
                <span class="checkout-item-price">${(item.unitPrice * item.qty).toLocaleString("fr-DZ")} DA</span>
                <button class="checkout-item-del" onclick="checkoutRemove(${idx})" aria-label="Remove item">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                  </svg>
                </button>
              </div>
            </div>
          </div>`,
            )
            .join("") + // Append bulk notice HTML here
          getBulkNoticeHTML() +
          `<div class="checkout-subtotal">
            <span data-i18n="checkout.subtotal">Subtotal</span>
            <span>${subtotal.toLocaleString("fr-DZ")} DA</span>
          </div>`;

        // apply lang
        const t = i18n[currentLang] || i18n.en;
        list.querySelectorAll("[data-i18n]").forEach((el) => {
          const key = el.getAttribute("data-i18n");
          if (t[key]) el.textContent = t[key];
        });

        updateOrderSummary();
      }

      function _itemMaxQty(item) {
        const pid = item.productId || item.id;
        const product = _allProducts.find(p => p.id === pid || p.productId === pid);
        if (!product) return 5;
        const variants = parseField(product.variants);
        const variantLabels = variants.map(v => typeof v === 'object' ? (v.weight ? `${v.weight}${v.unit||''}` : v.label || v.name || '') : String(v));
        const vIdx = Math.max(0, variantLabels.indexOf(item.variant));
        const v = variants[vIdx];
        if (v && typeof v === 'object' && v.flavorStock && item.flavor) {
          const s = Number(v.flavorStock[item.flavor]);
          return Math.min(5, isNaN(s) ? 5 : Math.max(1, s));
        }
        const flavorObjs = parseField(product.flavors).map(f => typeof f === 'object' ? { name: f.name || '', qty: f.qty || 0 } : { name: String(f), qty: 0 });
        if (flavorObjs.some(fo => fo.qty > 0) && item.flavor) {
          const fo = flavorObjs.find(f => f.name === item.flavor);
          if (fo) return Math.min(5, Math.max(1, fo.qty));
        }
        const stock = Number(product.stock);
        // Max quantity is 5 for individual items, regardless of stock
        return Math.min(5, isNaN(stock) || stock <= 0 ? 5 : Math.max(1, stock));
      }

      function checkoutChangeQty(idx, delta) {
        const items = cartGet();
        if (!items[idx]) return;
        items[idx].qty = Math.min(_itemMaxQty(items[idx]), Math.max(1, items[idx].qty + delta));
        cartSave(items);
        cartUpdateBadge();
        renderCheckoutItems();
        updateBulkNoticeVisibility();
      }

      function checkoutRemove(idx) {
        const items = cartGet();
        items.splice(idx, 1);
        cartSave(items);
        cartUpdateBadge();
        renderCheckoutItems();
        updateBulkNoticeVisibility();
      }

      function checkoutChangeFlavor(idx, flavorName) {
        const items = cartGet();
        if (!items[idx]) return;
        items[idx].flavor = flavorName;
        // Clamp qty to new flavor stock
        const max = _itemMaxQty(items[idx]);
        let adjusted = false;
        if (items[idx].qty > max) {
          items[idx].qty = Math.max(1, max);
          adjusted = true;
        }
        cartSave(items);
        renderCheckoutItems();
        if (adjusted) {
          const qtyEls = document.querySelectorAll('#checkoutItemsList .qty-value');
          if (qtyEls[idx]) qtyEls[idx].classList.add('qty-adjusted');
        }
        updateBulkNoticeVisibility();
      }

      function checkoutChangeVariant(idx, variantIndex) {
        const items = cartGet();
        if (!items[idx]) return;
        const product = _allProducts.find(p => p.id === (items[idx].productId || items[idx].id));
        if (!product) return;
        const variants = parseField(product.variants);
        const v = variants[variantIndex];
        if (!v) return;
        const base = typeof v === 'object' ? (Number(v.price) || 0) : 0;
        const disc = Number(product.discount) || 0;
        items[idx].unitPrice = disc > 0 ? Math.round(base * (1 - disc / 100)) : base;
        items[idx].variant = typeof v === 'object' ? (v.weight ? `${v.weight}${v.unit||''}` : v.label || v.name || '') : String(v);
        // Clamp qty to new variant stock
        const max = _itemMaxQty(items[idx]);
        let adjusted = false;
        if (items[idx].qty > max) {
          items[idx].qty = Math.max(1, max);
          adjusted = true;
        }
        cartSave(items);
        renderCheckoutItems();
        if (adjusted) {
          const qtyEls = document.querySelectorAll('#checkoutItemsList .qty-value');
          if (qtyEls[idx]) qtyEls[idx].classList.add('qty-adjusted');
        }
        updateBulkNoticeVisibility();
      }

      function updateOrderSummary() {
        const items = cartGet();
        const summaryList = document.getElementById("summaryItemsList");
        const subtotalEl = document.getElementById("summarySubtotal");
        const deliveryEl = document.getElementById("summaryDelivery");
        const totalEl = document.getElementById("summaryTotal");

        const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
        const rawDeliveryCost = getDeliveryCost()[selectedDelivery];
        const freeShip = selectedWilayaCode && isFreeDelivery(subtotal, items);
        const deliveryCost = freeShip ? 0 : rawDeliveryCost;
        const deliveryCharge = selectedWilayaCode ? deliveryCost : 0;
        const total = subtotal + deliveryCharge;

        if (summaryList) {
          if (!items.length) {
            summaryList.innerHTML = "";
          } else {
            summaryList.innerHTML = items
              .map(
                (item) => {
                  const _sp = _allProducts.find(p => p.id === (item.productId || item.id));
                  const displayName = _sp ? prodName(_sp) : item.name;
                  return `
              <div class="order-summary-row">
                <span class="order-summary-label">${displayName} × ${item.qty}</span>
                <span class="order-summary-val">${(item.unitPrice * item.qty).toLocaleString("fr-DZ")} DA</span>
              </div>`;
                },
              )
              .join("");
          }
        }

        if (subtotalEl)
          subtotalEl.textContent = subtotal.toLocaleString("fr-DZ") + " DA";

        if (deliveryEl) {
          if (!selectedWilayaCode) {
            deliveryEl.textContent = "Select wilaya";
          } else if (freeShip) {
            deliveryEl.innerHTML = `<span style="color:#22a06b;font-weight:600">FREE</span>`;
          } else {
            deliveryEl.textContent = `+${deliveryCost.toLocaleString("fr-DZ")} DA (${selectedDelivery === "home" ? "Home" : "Office"})`;
          }
        }

        if (totalEl)
          totalEl.textContent = total.toLocaleString("fr-DZ") + " DA";
      }

      function updateBulkNoticeVisibility() {
        const items = cartGet();
        const hasBulkItem = items.some(item => item.qty >= 5);
        const bulkNoticeEl = document.getElementById("bulkNoticeInCart");
        if (bulkNoticeEl) {
          bulkNoticeEl.style.display = hasBulkItem ? "flex" : "none";
        }
      }

      // Helper to get bulk notice HTML (for dynamic injection)
      function getBulkNoticeHTML() {
        const t = i18n[currentLang] || i18n.en;
        return `
          <div id="bulkNoticeInCart">
            <div class="bulk-notice-content">
              <div class="bulk-notice-icon"><svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="7" cy="7" r="3"/><circle cx="17" cy="17" r="3"/><path d="M18 6 6 18"/></svg></div>
              <div>
                <span class="bulk-notice-tag" data-i18n="detail.bulkLabel">${t["detail.bulkLabel"]}</span>
                <p class="bulk-notice-msg" data-i18n="detail.bulkNotice">${t["detail.bulkNotice"]}</p>
              </div>
            </div>
          </div>
        `;
      }

      /* ══════════════════════════════════════════════════════
         DELIVERY
      ══════════════════════════════════════════════════════ */
      function selectDelivery(type, _fromAvailability) {
        const w = WILAYAS[selectedWilayaCode];
        if (w && type === "home" && !w.domicile) return;
        if (w && type === "office" && !w.stopdesk) return;
        selectedDelivery = type;
        document
          .getElementById("deliveryHome")
          .classList.toggle("active", type === "home");
        document
          .getElementById("deliveryOffice")
          .classList.toggle("active", type === "office");
        if (selectedWilayaCode) populateLocationOptions();
        updateDeliveryPriceDisplay();
        updateOrderSummary();
      }

      /* ══════════════════════════════════════════════════════
         CART DRAWER
      ══════════════════════════════════════════════════════ */
      let _cartOpen = false;
      function toggleCart() {
        _cartOpen = !_cartOpen;
        document
          .getElementById("cartDrawer")
          .classList.toggle("open", _cartOpen);
        document
          .getElementById("cartOverlay")
          .classList.toggle("open", _cartOpen);
        document.body.style.overflow = _cartOpen ? "hidden" : "";
        if (_cartOpen) _renderCartDrawer();
      }
      function _renderCartDrawer() {
        const items = cartGet();
        const count = items.reduce((s, i) => s + i.qty, 0);
        const total = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
        document.getElementById("cartDrawerCount").textContent =
          `${count} item${count !== 1 ? "s" : ""}`;
        document.getElementById("cartDrawerTotal").textContent =
          total.toLocaleString();
        const body = document.getElementById("cartDrawerBody");
        if (!items.length) {
          body.innerHTML = `<div class="cart-empty-state"><svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg><p>Your cart is empty</p></div>`;
          return;
        }
        body.innerHTML = items
          .map(
            (item, idx) => `
          <div class="cart-row">
            <div class="cart-row-img">${item.imageUrl ? `<img src="${Array.isArray(item.imageUrl) ? item.imageUrl[0] : item.imageUrl}" alt="${item.name}">` : ""}</div>
            <div class="cart-row-info">
              <div class="cart-row-name">${item.name}</div>
              <div class="cart-row-meta">${[item.flavor, item.variant].filter(Boolean).join(" · ")}</div>
              <div class="cart-row-bot">
                <div class="ciq">
                  <button class="ciq-btn" onclick="cartQty(${idx},-1)">&#8722;</button>
                  <span class="ciq-val">${item.qty}</span>
                  <button class="ciq-btn" onclick="cartQty(${idx},1)">+</button>
                </div>
                <span class="cart-row-price">${(item.unitPrice * item.qty).toLocaleString()} DA</span>
              </div>
            </div>
            <button class="cart-row-del" onclick="cartRemove(${idx})" aria-label="Remove">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>`,
          )
          .join("");
      }
      function cartQty(idx, d) {
        const items = cartGet();
        if (!items[idx]) return;
        items[idx].qty = Math.min(_itemMaxQty(items[idx]), Math.max(1, items[idx].qty + d));
        cartSave(items);
        cartUpdateBadge();
        _renderCartDrawer();
        renderCheckoutItems();
      }
      function cartRemove(idx) {
        const items = cartGet();
        items.splice(idx, 1);
        cartSave(items);
        cartUpdateBadge();
        _renderCartDrawer();
        renderCheckoutItems();
      }
      function cartCheckout() {
        // Already on checkout — just close the drawer
        if (_cartOpen) toggleCart();
      }

      /* ══════════════════════════════════════════════════════
         CATEGORY NAV
      ══════════════════════════════════════════════════════ */
      function renderCatNav(cats, subs, subSubs) {
        const mobile = document.getElementById("mobileCatItems");
        if (!mobile) return;
        const chevron = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg>`;
        const viewAllLabel = currentLang === "ar" ? "الكل" : currentLang === "fr" ? "Tout voir" : "View All";
        mobile.innerHTML = cats.map((cat) => {
          const catSubs = subs.filter(
            (s) => Array.isArray(s.categoryIds) && s.categoryIds.includes(cat.id),
          );
          const label = (typeof catName === "function" ? catName(cat) : null) || cat.name;
          if (catSubs.length === 0) {
            return `<a href="/products?cat=${encodeURIComponent(cat.id)}" class="m-link">${label}</a>`;
          }
          return `
            <div class="m-cat-item">
              <button class="m-link m-cat-toggle" onclick="toggleMobileCat(this)">
                <span>${label}</span> ${chevron}
              </button>
              <div class="m-sub">
                <a href="/products?cat=${encodeURIComponent(cat.id)}" class="m-sub-link m-sub-all">${label} — ${viewAllLabel}</a>
                ${catSubs.map((s) => {
                  const subLabel = (typeof catName === "function" ? catName(s) : null) || s.name;
                  const subSubItems = (subSubs || []).filter((ss) => Array.isArray(ss.subCategoryIds) && ss.subCategoryIds.includes(s.id));
                  if (subSubItems.length === 0) {
                    return `<a href="/products?sub=${encodeURIComponent(s.id)}" class="m-sub-link">${subLabel}</a>`;
                  }
                  return `
                    <div class="m-subsub-cat-item">
                      <button class="m-sub-link m-subsub-toggle" onclick="toggleMobileSubCat(this)">
                        <span>${subLabel}</span> ${chevron}
                      </button>
                      <div class="m-subsub">
                        <a href="/products?sub=${encodeURIComponent(s.id)}" class="m-subsub-link m-subsub-all">${subLabel} — ${viewAllLabel}</a>
                        ${subSubItems.map((ss) => `<a href="/products?subsub=${encodeURIComponent(ss.id)}" class="m-subsub-link">${(typeof catName === "function" ? catName(ss) : null) || ss.name}</a>`).join("")}
                      </div>
                    </div>`;
                }).join("")}
              </div>
            </div>`;
        }).join("");
      }

      function scrollToFooter(e) {
        if (e) e.preventDefault();
        const footer = document.querySelector(".site-footer") || document.getElementById("footerPlaceholder");
        if (footer) footer.scrollIntoView({ behavior: "smooth", block: "start" });
      }

      var _wlStart = Date.now();
      function hideLoader() {
        var s = document.getElementById('dataSpinner');
        if (s) s.style.display = 'none';
        var l = document.getElementById('pageLoader');
        if (!l || l._exiting) return;
        sessionStorage.setItem('bb_wl', '1');
        var delay = Math.max(0, 1600 - (Date.now() - _wlStart));
        setTimeout(function() {
          l._exiting = true;
          l.classList.add('wl-exit');
          setTimeout(function() { l.classList.add('hidden'); }, 700);
        }, delay);
      }

      /* ══════════════════════════════════════════════════════
         DATA LOADING
      ══════════════════════════════════════════════════════ */
      async function loadData() {
        try {
          const [res, rawSettings] = await Promise.all([
            getInitialData(),
            fetch(SUPABASE_URL + "/rest/v1/settings?select=key,value", {
              headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY }
            }).then(r => r.json()).catch(() => []),
          ]);
          if (!res || !res.success) throw new Error("getInitialData failed");
          _allCategories = res.categories || [];
          _allSubCategories = res.subCategories || [];
          _allSubSubCategories = res.subSubCategories || [];
          _deliveryPrices = res.deliveryPrices || [];
          _allProducts = res.products || [];
          _storeSettings = {};
          if (Array.isArray(rawSettings)) rawSettings.forEach(r => { _storeSettings[r.key] = r.value; });
          else _storeSettings = res.settings || {};
          const bundle = res.bundle || {};
          // Max quantity is 5 for individual items, regardless of stock
          if (bundle.bundleId) _bundleId = bundle.bundleId;
          if (Array.isArray(res.orders)) _topSoldIds = computeTopSoldIds(res.orders, _allProducts);
          renderCatNav(_allCategories, _allSubCategories, _allSubSubCategories);
          renderCheckoutItems();
          renderAlsoLike();

          // ── Facebook Pixel ──
          if (window.TaurusPixel) {
            window.TaurusPixel.init(_storeSettings);
            const cartItems = cartGet();
            const subtotal = cartItems.reduce((s, i) => s + i.unitPrice * i.qty, 0);
            window.TaurusPixel.trackInitiateCheckout(cartItems, subtotal);
          }

          // ── Footer categories (max 6) ──
          const footerList = document.getElementById("footerCategoryList");
          if (footerList) {
            footerList.innerHTML = _allCategories
              .slice(0, 6)
              .map((cat) => `<li><a href="/products?cat=${encodeURIComponent(cat.id)}">${cat.name}</a></li>`)
              .join("");
          }
        } catch (err) {
                    // Max quantity is 5 for individual items, regardless of stock

          console.error("Failed to load data:", err);
        }
        hideLoader();
        populateWilayas();
      }

      function renderAlsoLike() {
        const grid = document.getElementById("alsoLikeGrid");
        if (!grid || !_allProducts.length) return;
        const cartIds = cartGet().map((i) => i.id);
        const others = _allProducts.filter((p) => p.status !== "inactive" && Number(p.stock) > 0);
        const picked = others
          .map((p) => ({ p, sort: Math.random() }))
          .sort((a, b) => a.sort - b.sort)
          .slice(0, 4)
          .map((x) => x.p);

        grid.innerHTML = picked
          .map((p) => {
            const variants = parseField(p.variants);
            const basePrice = variants.length > 0 ? Number(variants[0].price) || 0 : 0;
            const discount = Number(p.discount) || 0;
            const currentPrice = discount > 0 ? Math.round(basePrice * (1 - discount / 100)) : basePrice;
            const oldPrice = discount > 0 ? basePrice : null;
            const saveLabel = discount > 0 ? `-${discount}%` : null;

            const _alsoImgs = Array.isArray(p.imageUrl) ? p.imageUrl : (p.imageUrl ? [p.imageUrl] : []);
            const img = _alsoImgs[0]
              ? `<img src="${_alsoImgs[0]}" alt="${p.name}" class="img-primary" />${_alsoImgs[1] ? `<img src="${_alsoImgs[1]}" alt="${p.name}" class="img-hover" />` : ""}`
              : `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--gray-200)" stroke-width="1"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/></svg>`;
            const badge = computeBadge(p, _bundleId, _topSoldIds);
            return `
            <div class="also-card" onclick="window.location.href='/product-detail?id=${p.id}'" style="cursor:pointer">
              <div class="also-card-img">${img}${badge ? `<span class="product-badge badge-${badge.type}">${badge.label}</span>` : ''}${saveLabel ? `<span class="product-badge badge-promo" style="top:auto;bottom:10px;left:10px;">${saveLabel}</span>` : ''}</div>
              <div class="also-card-body">
                <div class="also-card-name">${p.name}</div>
                <div style="display:flex; align-items:baseline; gap:8px; direction:ltr;">
                  <div class="also-card-price">${currentPrice.toLocaleString("fr-DZ")} DA</div>
                  ${oldPrice ? `<span style="font-size:12px; color:var(--gray-400); text-decoration:line-through;">${oldPrice.toLocaleString("fr-DZ")} DA</span>` : ""}
                </div>
                <div class="also-card-actions">
                  ${Number(p.stock) <= 0
                    ? `<button class="also-btn-cart" disabled style="opacity:0.45;cursor:not-allowed">Out of Stock</button>`
                    : `<button class="also-btn-cart" onclick="event.stopPropagation();openAddToCartModal('${p.id}')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
                    Add to Cart
                  </button>`}
                  <button class="also-btn-buy" onclick="event.stopPropagation();window.location.href='/product-detail?id=${p.id}'">
                    Buy Now
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m9 18 6-6-6-6"/></svg>
                  </button>
                </div>
              </div>
            </div>`;
          })
          .join("");
      }

      /* ── ADD-TO-CART MODAL (also-like) ── */
      let _atcProduct = null, _atcQty = 1, _atcFlavor = "", _atcVariantIdx = 0, _atcFlavorObjs = [];
      function _atcRenderFlavorOptions() {
        const p = _atcProduct;
        if (!p || !_atcFlavorObjs.length) return;
        const variants = typeof p.variants === "string" ? JSON.parse(p.variants) : (p.variants || []);
        const v = variants[_atcVariantIdx];
        const hasFlavorStock = v && typeof v === "object" && v.flavorStock !== undefined;
        const hasOldQty = !hasFlavorStock && _atcFlavorObjs.some(fo => fo.qty > 0);
        const isOOS = (fo) => {
          if (hasFlavorStock) return v.flavorStock[fo.name] !== undefined && v.flavorStock[fo.name] <= 0;
          if (hasOldQty) return fo.qty <= 0;
          return false;
        };
        const firstAvail = _atcFlavorObjs.find(fo => !isOOS(fo)) || _atcFlavorObjs[0];
        if (!_atcFlavor || isOOS({ name: _atcFlavor })) _atcFlavor = firstAvail.name;
        document.getElementById("atcFlavorOptions").innerHTML = _atcFlavorObjs.map(fo => {
          const oos = isOOS(fo);
          const active = fo.name === _atcFlavor;
          return `<button class="atc-option${active ? " active" : ""}" ${oos ? 'disabled style="opacity:.4;cursor:not-allowed;text-decoration:line-through;"' : `onclick="atcPickFlavor(this,'${fo.name.replace(/'/g, "\\'")}')"`}>${fo.name}${oos ? " (OOS)" : ""}</button>`;
        }).join("");
      }
      function openAddToCartModal(productId) {
        const p = _allProducts.find(x => x.id === productId); if (!p) return;
        if (Number(p.stock) <= 0) return;
        _atcProduct = p; _atcQty = 1; _atcFlavor = ""; _atcVariantIdx = 0;
        const _atcImg0 = Array.isArray(p.imageUrl) ? p.imageUrl[0] : p.imageUrl;
        document.getElementById("atcImg").innerHTML = _atcImg0
          ? `<img src="${_atcImg0}" alt="${p.name}">`
          : `<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/></svg>`;
        document.getElementById("atcName").textContent = p.name;
        _atcRefreshPrice();
        _atcFlavorObjs = (typeof p.flavors === "string" ? JSON.parse(p.flavors) : (p.flavors || []))
          .map(f => typeof f === "object" ? { name: f.name || f.label || "", qty: f.qty || 0 } : { name: String(f), qty: 0 })
          .filter(fo => fo.name);
        document.getElementById("atcFlavorSection").style.display = _atcFlavorObjs.length ? "" : "none";
        _atcRenderFlavorOptions();
        const variants = typeof p.variants === "string" ? JSON.parse(p.variants) : (p.variants || []);
        const weightSec = document.getElementById("atcWeightSection");
        if (variants.length) {
          document.getElementById("atcWeightOptions").innerHTML = variants.map((v, i) => {
            const lbl = typeof v === "object" ? (v.weight ? `${v.weight}${v.unit||""}` : v.label || v.name || `Option ${i+1}`) : String(v);
            return `<button class="atc-option${i===0?" active":""}" onclick="atcPickVariant(this,${i})">${lbl}</button>`;
          }).join("");
          weightSec.style.display = "";
        } else { weightSec.style.display = "none"; }
        document.getElementById("atcQtyVal").textContent = 1;
        document.getElementById("atcOverlay").classList.add("open");
        document.body.style.overflow = "hidden";
      }
      function _atcRefreshPrice() {
        const p = _atcProduct; if (!p) return;
        const variants = typeof p.variants === "string" ? JSON.parse(p.variants) : (p.variants || []);
        const v = variants[_atcVariantIdx];
        const base = v && typeof v === "object" ? (v.price || 0) : 0;
        const disc = p.discount || 0;
        const final = disc > 0 ? Math.round(base * (1 - disc/100)) : base;
        document.getElementById("atcPrice").textContent = final > 0 ? `${final.toLocaleString()} DA` : "";
      }
      function atcPickFlavor(btn, f) {
        document.querySelectorAll("#atcFlavorOptions .atc-option").forEach(b => b.classList.remove("active"));
        btn.classList.add("active"); _atcFlavor = f;
      }
      function atcPickVariant(btn, idx) {
        document.querySelectorAll("#atcWeightOptions .atc-option").forEach(b => b.classList.remove("active"));
        btn.classList.add("active"); _atcVariantIdx = idx; _atcRefreshPrice();
        _atcRenderFlavorOptions();
      }
      function _atcCurrentFlavorQty() {
        const p = _atcProduct;
        if (!p) return 5;
        const variants = typeof p.variants === "string" ? JSON.parse(p.variants) : (p.variants || []);
        const v = variants[_atcVariantIdx];
        if (v && typeof v === "object" && v.flavorStock && _atcFlavor) return Number(v.flavorStock[_atcFlavor]) || 0;
        if (!_atcFlavorObjs.length || !_atcFlavorObjs.some(fo => fo.qty > 0)) return Number(p.stock) || 5;
        const fo = _atcFlavorObjs.find(f => f.name === _atcFlavor);
        return fo ? fo.qty : 1;
      }
      function atcChangeQty(d) { const maxQty = Math.min(5, _atcCurrentFlavorQty()); _atcQty = Math.min(maxQty, Math.max(1, _atcQty + d)); document.getElementById("atcQtyVal").textContent = _atcQty; }
      function closeAddToCartModal() { document.getElementById("atcOverlay").classList.remove("open"); document.body.style.overflow = ""; }
      function confirmAddToCart() {
        const p = _atcProduct; if (!p) return;
        const variants = typeof p.variants === "string" ? JSON.parse(p.variants) : (p.variants || []);
        const v = variants[_atcVariantIdx];
        const base = v && typeof v === "object" ? (v.price || 0) : 0;
        const disc = p.discount || 0;
        const unitPrice = disc > 0 ? Math.round(base * (1 - disc/100)) : base;
        const variantLabel = v ? (typeof v === "object" ? (v.weight ? `${v.weight}${v.unit||""}` : v.label || v.name || "") : String(v)) : "";
        const items = cartGet();
        const existing = items.find(i => i.productId === p.id && i.flavor === _atcFlavor && i.variant === variantLabel);
        if (existing) { existing.qty = Math.min(_itemMaxQty(existing), existing.qty + _atcQty); }
        else { items.push({ productId: p.id, name: p.name, imageUrl: (Array.isArray(p.imageUrl) ? p.imageUrl[0] : p.imageUrl) || "", unitPrice, qty: _atcQty, flavor: _atcFlavor, variant: variantLabel }); }
        cartSave(items); cartUpdateBadge(); renderCheckoutItems(); closeAddToCartModal();
        if (!_cartOpen) toggleCart(); else _renderCartDrawer();
      }

      // Real ecom-dz.com reference list (GET /wilayas) — 58 official wilayas.
      // domicile/stopdesk flags: false means that delivery mode is not offered
      // by the courier for that wilaya (currently: Bordj Badji Mokhtar, In Guezzam
      // have neither — see _wilayaUndeliverable()).
      const WILAYAS = {
        1: { name: "Adrar", domicile: true, stopdesk: true },
        2: { name: "Chlef", domicile: true, stopdesk: true },
        3: { name: "Laghouat", domicile: true, stopdesk: true },
        4: { name: "Oum El Bouaghi", domicile: true, stopdesk: true },
        5: { name: "Batna", domicile: true, stopdesk: true },
        6: { name: "Bejaia", domicile: true, stopdesk: true },
        7: { name: "Biskra", domicile: true, stopdesk: true },
        8: { name: "Bechar", domicile: true, stopdesk: true },
        9: { name: "Blida", domicile: true, stopdesk: true },
        10: { name: "Bouira", domicile: true, stopdesk: true },
        11: { name: "Tamanrasset", domicile: true, stopdesk: true },
        12: { name: "Tebessa", domicile: true, stopdesk: true },
        13: { name: "Tlemcen", domicile: true, stopdesk: true },
        14: { name: "Tiaret", domicile: true, stopdesk: true },
        15: { name: "Tizi Ouzou", domicile: true, stopdesk: true },
        16: { name: "Alger", domicile: true, stopdesk: true },
        17: { name: "Djelfa", domicile: true, stopdesk: true },
        18: { name: "Jijel", domicile: true, stopdesk: true },
        19: { name: "Sétif", domicile: true, stopdesk: true },
        20: { name: "Saida", domicile: true, stopdesk: true },
        21: { name: "Skikda", domicile: true, stopdesk: true },
        22: { name: "Sidi Bel Abbès", domicile: true, stopdesk: true },
        23: { name: "Annaba", domicile: true, stopdesk: true },
        24: { name: "Guelma", domicile: true, stopdesk: true },
        25: { name: "Constantine", domicile: true, stopdesk: true },
        26: { name: "Medea", domicile: true, stopdesk: true },
        27: { name: "Mostaganem", domicile: true, stopdesk: true },
        28: { name: "M'Sila", domicile: true, stopdesk: true },
        29: { name: "Mascara", domicile: true, stopdesk: true },
        30: { name: "Ouargla", domicile: true, stopdesk: true },
        31: { name: "Oran", domicile: true, stopdesk: true },
        32: { name: "El Bayadh", domicile: true, stopdesk: true },
        33: { name: "Illizi", domicile: true, stopdesk: true },
        34: { name: "Bordj Bou Arreridj", domicile: true, stopdesk: true },
        35: { name: "Boumerdes", domicile: true, stopdesk: true },
        36: { name: "El Tarf", domicile: true, stopdesk: true },
        37: { name: "Tindouf", domicile: true, stopdesk: true },
        38: { name: "Tissemsilt", domicile: true, stopdesk: true },
        39: { name: "El Oued", domicile: true, stopdesk: true },
        40: { name: "Khenchela", domicile: true, stopdesk: true },
        41: { name: "Souk Ahras", domicile: true, stopdesk: true },
        42: { name: "Tipaza", domicile: true, stopdesk: true },
        43: { name: "Mila", domicile: true, stopdesk: true },
        44: { name: "Ain Defla", domicile: true, stopdesk: true },
        45: { name: "Naama", domicile: true, stopdesk: true },
        46: { name: "Ain Temouchent", domicile: true, stopdesk: true },
        47: { name: "Ghardaia", domicile: true, stopdesk: true },
        48: { name: "Relizane", domicile: true, stopdesk: true },
        49: { name: "Timimoun", domicile: true, stopdesk: true },
        50: { name: "Bordj Badji Mokhtar", domicile: false, stopdesk: false },
        51: { name: "Ouled Djellal", domicile: true, stopdesk: true },
        52: { name: "Béni Abbès", domicile: true, stopdesk: true },
        53: { name: "In Salah", domicile: true, stopdesk: true },
        54: { name: "In Guezzam", domicile: false, stopdesk: false },
        55: { name: "Touggourt", domicile: true, stopdesk: true },
        56: { name: "Djanet", domicile: true, stopdesk: true },
        57: { name: "M'Ghair", domicile: true, stopdesk: true },
        58: { name: "Meniaa", domicile: true, stopdesk: true },
      };

      function _wilayaUndeliverable(id) {
        const w = WILAYAS[id];
        return !w || (!w.domicile && !w.stopdesk);
      }

      /* Live reference data for the selected wilaya, fetched server-side
         (credentials never touch the browser) via ecom-communes / ecom-stopdesks. */
      let _communeCache = [];   // string[] of livrable commune names
      let _stopdeskCache = [];  // {codeStopdesk, nomBureau, adresse, commune}[]

      async function fetchCommunes(wilayaId) {
        try {
          const res = await fetch(
            SUPABASE_URL + "/functions/v1/ecom-communes?id_wilaya=" + wilayaId,
            { headers: { Authorization: "Bearer " + SUPABASE_ANON_KEY } }
          );
          const data = await res.json();
          return data && data.success ? data.communes.map((c) => c.commune) : [];
        } catch (e) {
          return [];
        }
      }

      async function fetchStopdesks(wilayaId) {
        try {
          const res = await fetch(
            SUPABASE_URL + "/functions/v1/ecom-stopdesks?id_wilaya=" + wilayaId,
            { headers: { Authorization: "Bearer " + SUPABASE_ANON_KEY } }
          );
          const data = await res.json();
          return data && data.success ? data.stopdesks : [];
        } catch (e) {
          return [];
        }
      }

      /* ══════════════════════════════════════════════════════
         CUSTOM DROPDOWN (Wilaya / Commune)
      ══════════════════════════════════════════════════════ */
      function toggleCustomSelect(name) {
        const trigger = document.getElementById(name + "Trigger");
        const list = document.getElementById(name + "Dropdown");
        if (trigger.getAttribute("aria-disabled") === "true") return;
        const isOpen = !dropdownState[name];
        closeAllDropdowns();
        if (isOpen) {
          dropdownState[name] = true;
          trigger.classList.add("open");
          trigger.setAttribute("aria-expanded", "true");
          list.classList.add("open");
          const searchInput = list.querySelector("input");
          if (searchInput) {
            searchInput.value = "";
            filterDropdown(name, "");
            setTimeout(() => searchInput.focus(), 50);
          }
        }
      }

      function closeAllDropdowns() {
        ["wilaya", "commune"].forEach((name) => {
          dropdownState[name] = false;
          const trigger = document.getElementById(name + "Trigger");
          const list = document.getElementById(name + "Dropdown");
          if (trigger) {
            trigger.classList.remove("open");
            trigger.setAttribute("aria-expanded", "false");
          }
          if (list) list.classList.remove("open");
        });
      }

      document.addEventListener("click", (e) => {
        if (!e.target.closest(".custom-select-wrap")) closeAllDropdowns();
        if (!e.target.closest("#desktopSearch")) {
          const dd = document.getElementById("searchDropdown");
          if (dd) dd.classList.remove("open");
        }
      });

      function handleDropdownKey(e, name) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleCustomSelect(name);
        }
        if (e.key === "Escape") closeAllDropdowns();
      }

      function filterDropdown(name, query) {
        const optionsEl = document.getElementById(name + "Options");
        const allOpts = optionsEl.querySelectorAll(".dropdown-option");
        let visibleCount = 0;
        allOpts.forEach((opt) => {
          const match = opt.dataset.label
            .toLowerCase()
            .includes(query.toLowerCase());
          opt.style.display = match ? "" : "none";
          if (match) visibleCount++;
        });
        let emptyEl = optionsEl.querySelector(".dropdown-empty");
        if (!visibleCount) {
          if (!emptyEl) {
            emptyEl = document.createElement("div");
            emptyEl.className = "dropdown-empty";
            optionsEl.appendChild(emptyEl);
          }
          emptyEl.textContent = "No results found";
          emptyEl.style.display = "";
        } else if (emptyEl) emptyEl.style.display = "none";
      }

      async function selectWilayaOption(code, label) {
        selectedWilayaCode = code;
        document.getElementById("wilayaLabel").textContent = label;
        const trigger = document.getElementById("wilayaTrigger");
        trigger.classList.remove("placeholder", "error-field");
        document.getElementById("wilayaErr").textContent = "";
        document
          .querySelectorAll("#wilayaOptions .dropdown-option")
          .forEach((o) => {
            const sel = o.dataset.value === code;
            o.classList.toggle("selected", sel);
            o.querySelector(".check-icon").style.display = sel
              ? "block"
              : "none";
          });
        closeAllDropdowns();
        await applyWilayaAvailability(code);
        await populateLocationOptions();
        updateDeliveryPriceDisplay();
        updateOrderSummary();
      }

      /* Enables/disables the Home vs Office delivery options based on what
         ecom-dz actually offers for this wilaya, and auto-switches away from
         a mode that isn't offered. Shows a blocking message if neither is. */
      async function applyWilayaAvailability(code) {
        const w = WILAYAS[code];
        const homeEl = document.getElementById("deliveryHome");
        const officeEl = document.getElementById("deliveryOffice");
        const undeliverable = !w || (!w.domicile && !w.stopdesk);
        let warnEl = document.getElementById("wilayaUndeliverableWarn");
        if (!warnEl) {
          warnEl = document.createElement("div");
          warnEl.id = "wilayaUndeliverableWarn";
          warnEl.className = "error-msg";
          warnEl.style.display = "block";
          warnEl.style.marginTop = "6px";
          document.getElementById("wilayaWrap").insertAdjacentElement("afterend", warnEl);
        }
        warnEl.textContent = undeliverable
          ? "This wilaya is not currently deliverable. Please choose another wilaya."
          : "";

        [ [homeEl, w ? w.domicile : true], [officeEl, w ? w.stopdesk : true] ].forEach(([el, allowed]) => {
          if (!el) return;
          el.classList.toggle("delivery-option-disabled", !allowed);
          el.style.pointerEvents = allowed ? "" : "none";
          el.style.opacity = allowed ? "" : "0.4";
        });

        if (w && !w.domicile && selectedDelivery === "home") selectDelivery("office", true);
        else if (w && !w.stopdesk && selectedDelivery === "office") selectDelivery("home", true);
      }

      async function populateLocationOptions() {
        const trigger = document.getElementById("communeTrigger");
        const optionsEl = document.getElementById("communeOptions");
        const labelEl = document.getElementById("communeLabel");
        const fieldLabelEl = document.getElementById("communeFieldLabel");
        selectedCommuneName = "";
        selectedCodeStopdesk = "";
        optionsEl.innerHTML = "";
        if (!selectedWilayaCode || _wilayaUndeliverable(selectedWilayaCode)) {
          labelEl.textContent = "Select wilaya first";
          trigger.classList.add("placeholder");
          trigger.setAttribute("aria-disabled", "true");
          return;
        }

        const isOffice = selectedDelivery === "office";
        fieldLabelEl.textContent = isOffice ? "Stopdesk" : "Commune";
        labelEl.textContent = isOffice ? "Loading stopdesks…" : "Loading communes…";
        trigger.classList.add("placeholder");
        trigger.setAttribute("aria-disabled", "true");

        if (isOffice) {
          _stopdeskCache = await fetchStopdesks(selectedWilayaCode);
          _stopdeskCache.forEach((s) => {
            const div = document.createElement("div");
            const label = `${s.nomBureau}${s.adresse ? " — " + s.adresse : ""}`;
            div.className = "dropdown-option";
            div.dataset.value = s.codeStopdesk;
            div.dataset.label = label;
            div.innerHTML = `<span>${label}</span><svg class="check-icon" style="display:none;flex-shrink:0;" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`;
            div.onclick = () => selectStopdeskOption(s.codeStopdesk, label);
            optionsEl.appendChild(div);
          });
        } else {
          _communeCache = await fetchCommunes(selectedWilayaCode);
          _communeCache.forEach((name) => {
            const div = document.createElement("div");
            div.className = "dropdown-option";
            div.dataset.value = name;
            div.dataset.label = name;
            div.innerHTML = `<span>${name}</span><svg class="check-icon" style="display:none;flex-shrink:0;" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`;
            div.onclick = () => selectCommuneOption(name);
            optionsEl.appendChild(div);
          });
        }

        labelEl.textContent = isOffice ? "Select stopdesk…" : "Select commune…";
        trigger.removeAttribute("aria-disabled");
      }

      function updateDeliveryPriceDisplay() {
        const costs = getDeliveryCost();
        const homePriceEl = document.querySelector(
          "#deliveryHome .delivery-option-price",
        );
        const officePriceEl = document.querySelector(
          "#deliveryOffice .delivery-option-price",
        );
        const _items = cartGet();
        const _subtotal = _items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
        const _free = selectedWilayaCode && isFreeDelivery(_subtotal, _items);
        if (homePriceEl)
          homePriceEl.innerHTML = !selectedWilayaCode ? "—"
            : _free ? `<span style="color:#22a06b;font-weight:600">FREE</span>`
            : `+${costs.home.toLocaleString("fr-DZ")} DA`;
        if (officePriceEl)
          officePriceEl.innerHTML = !selectedWilayaCode ? "—"
            : _free ? `<span style="color:#22a06b;font-weight:600">FREE</span>`
            : `+${costs.office.toLocaleString("fr-DZ")} DA`;
      }

      function selectCommuneOption(name) {
        selectedCommuneName = name;
        selectedCodeStopdesk = "";
        document.getElementById("communeLabel").textContent = name;
        const trigger = document.getElementById("communeTrigger");
        trigger.classList.remove("placeholder", "error-field");
        document.getElementById("communeErr").textContent = "";
        document
          .querySelectorAll("#communeOptions .dropdown-option")
          .forEach((o) => {
            const sel = o.dataset.value === name;
            o.classList.toggle("selected", sel);
            o.querySelector(".check-icon").style.display = sel
              ? "block"
              : "none";
          });
        closeAllDropdowns();
      }

      function selectStopdeskOption(code, label) {
        selectedCodeStopdesk = code;
        selectedCommuneName = "";
        document.getElementById("communeLabel").textContent = label;
        const trigger = document.getElementById("communeTrigger");
        trigger.classList.remove("placeholder", "error-field");
        document.getElementById("communeErr").textContent = "";
        document
          .querySelectorAll("#communeOptions .dropdown-option")
          .forEach((o) => {
            const sel = o.dataset.value === code;
            o.classList.toggle("selected", sel);
            o.querySelector(".check-icon").style.display = sel
              ? "block"
              : "none";
          });
        closeAllDropdowns();
      }

      function populateWilayas() {
        const optionsEl = document.getElementById("wilayaOptions");
        optionsEl.innerHTML = "";
        Object.entries(WILAYAS)
          .sort((a, b) => parseInt(a[0]) - parseInt(b[0]))
          .forEach(([code, data]) => {
            const label = `${code} - ${data.name}`;
            const div = document.createElement("div");
            div.className = "dropdown-option";
            div.dataset.value = code;
            div.dataset.label = label;
            div.innerHTML = `<span>${label}</span><svg class="check-icon" style="display:none;flex-shrink:0;" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`;
            div.onclick = () => selectWilayaOption(code, label);
            optionsEl.appendChild(div);
          });
      }

      /* ══════════════════════════════════════════════════════
         FORM VALIDATION & SUBMIT
      ══════════════════════════════════════════════════════ */
      function validateField(id, errId, msg) {
        const el = document.getElementById(id);
        const err = document.getElementById(errId);
        const val = el ? el.value.trim() : "";
        if (!val) {
          if (el) el.classList.add("error");
          err.textContent = msg;
          return false;
        }
        if (el) el.classList.remove("error");
        err.textContent = "";
        return true;
      }

      function validateCustomField(value, errId, msg) {
        const err = document.getElementById(errId);
        const trigger = document.getElementById(
          errId.replace("Err", "Trigger"),
        );
        if (!value) {
          if (trigger) trigger.classList.add("error-field");
          err.textContent = msg;
          return false;
        }
        if (trigger) trigger.classList.remove("error-field");
        err.textContent = "";
        return true;
      }

      async function submitOrder() {
        // Bot checks
        if (document.getElementById("hp_website").value !== "") return;
        if (Date.now() - PAGE_LOAD_TIME < 4000) {
          showToast("Please review your order before submitting.");
          return;
        }

        let valid = true;
        valid =
          validateField(
            "firstName",
            "firstNameErr",
            "First name is required",
          ) && valid;
        valid =
          validateField("lastName", "lastNameErr", "Last name is required") &&
          valid;
        valid =
          validateField("phone", "phoneErr", "Phone number is required") &&
          valid;
        valid =
          validateCustomField(
            selectedWilayaCode,
            "wilayaErr",
            "Please select a wilaya",
          ) && valid;
        if (selectedWilayaCode && _wilayaUndeliverable(selectedWilayaCode)) {
          showToast("This wilaya is not currently deliverable. Please choose another.");
          return;
        }
        valid =
          validateCustomField(
            selectedDelivery === "office" ? selectedCodeStopdesk : selectedCommuneName,
            "communeErr",
            selectedDelivery === "office" ? "Please select a stopdesk" : "Please select a commune",
          ) && valid;

        const phoneEl = document.getElementById("phone");
        if (phoneEl.value && !/^(05|06|07)[0-9]{8}$/.test(phoneEl.value.trim().replace(/\s/g, ""))) {
          phoneEl.classList.add("error");
          document.getElementById("phoneErr").textContent =
            "Enter a valid Algerian phone number (05x, 06x or 07x)";
          valid = false;
        }

        const items = cartGet();
        if (!items.length) {
          showToast("Your cart is empty");
          return;
        }

        if (!valid) {
          showToast("Please fill all required fields");
          return;
        }

        const firstName = document.getElementById("firstName").value.trim();
        const lastName = document.getElementById("lastName").value.trim();
        const phone = document.getElementById("phone").value.trim();
        const address = document.getElementById("address").value.trim();
        const wilayaData = WILAYAS[selectedWilayaCode];
        const wilayaName = wilayaData ? wilayaData.name : selectedWilayaCode;
        const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
        const deliveryCost = isFreeDelivery(subtotal, items) ? 0 : getDeliveryCost()[selectedDelivery];
        const total = subtotal + deliveryCost;

        const payload = {
          action: "submitCartOrder",
          firstName,
          lastName,
          phone,
          address,
          wilaya: `${selectedWilayaCode} - ${wilayaName}`,
          idWilaya: parseInt(selectedWilayaCode, 10),
          commune: selectedDelivery === "office" ? "" : selectedCommuneName,
          codeStopdesk: selectedDelivery === "office" ? selectedCodeStopdesk : "",
          deliveryType: selectedDelivery,
          deliveryCost: deliveryCost,
          items: items.map((i) => ({
            productId: i.productId || i.id || "",
            name: i.name,
            flavor: i.flavor || "",
            variant: i.variant || "",
            qty: i.qty,
            unitPrice: i.unitPrice,
            lineTotal: i.unitPrice * i.qty,
          })),
          subtotal,
          total,
        };

        const submitBtn = document.getElementById("submitOrderBtn");
        if (submitBtn) { submitBtn.disabled = true; submitBtn.style.opacity = "0.6"; }
        try {
          const res = await fetch(SUPABASE_URL + "/functions/v1/submit-order", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + SUPABASE_ANON_KEY }, body: JSON.stringify(payload) });
          const data = await res.json().catch(() => ({ success: true }));
          if (!data || data.success === false) {
            showToast((data && data.error) || "Order failed. Please try again.");
            return;
          }
          if (window.TaurusPixel) {
            window.TaurusPixel.trackPurchase(data.orderId || data.id || ("ORD-" + Date.now()), total, items);
          }
          document.getElementById("successMsg").textContent = successMessage(firstName, items.length, total);
          document.getElementById("successOverlay").classList.add("show");
        } catch (e) {
          // Network error — still show success since order may have gone through
          if (window.TaurusPixel) {
            window.TaurusPixel.trackPurchase("ORD-" + Date.now(), total, items);
          }
          document.getElementById("successMsg").textContent = successMessage(firstName, items.length, total);
          document.getElementById("successOverlay").classList.add("show");
        } finally {
          if (submitBtn) { submitBtn.disabled = false; submitBtn.style.opacity = ""; }
        }
      }

      function closeSuccess() {
        localStorage.removeItem(CART_KEY);
        document.getElementById("successOverlay").classList.remove("show");
        window.location.href = "/products";
      }

      /* ══════════════════════════════════════════════════════
         SEARCH
      ══════════════════════════════════════════════════════ */
      function parseField(val) {
        if (!val) return [];
        if (Array.isArray(val)) return val;
        const s = String(val).trim();
        if (s === "" || s === "[]") return [];
        if (s.startsWith("[")) {
          try {
            return JSON.parse(s);
          } catch (e) {}
        }
        return s
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean);
      }

      function getProductPrice(p, variantIndex) {
        const idx = variantIndex != null ? variantIndex : 0;
        const variants = parseField(p.variants);
        const base =
          variants.length > idx ? Number(variants[idx].price) || 0 : 0;
        const disc = Number(p.discount) || 0;
        return disc > 0 ? Math.round(base * (1 - disc / 100)) : base;
      }

      function handleSearch(query) {
        const dropdown = document.getElementById("searchDropdown");
        const q = (query || "").trim().toLowerCase();
        if (!q) {
          dropdown.classList.remove("open");
          dropdown.innerHTML = "";
          return;
        }
        const matches = _allProducts
          .filter(
            (p) =>
              p.name.toLowerCase().includes(q) ||
              (p.brand || "").toLowerCase().includes(q) ||
              parseField(p.flavors).some((f) =>
                (typeof f === "object" ? f.name || "" : String(f))
                  .toLowerCase()
                  .includes(q),
              ),
          );
        if (!matches.length) {
          dropdown.innerHTML = `<div class="search-drop-empty">No results for "${query}"</div>`;
          dropdown.classList.add("open");
          return;
        }
        dropdown.innerHTML = matches
          .map((p) => {
            const price = getProductPrice(p, 0).toLocaleString("fr-DZ");
            const _t0 = Array.isArray(p.imageUrl) ? p.imageUrl[0] : p.imageUrl;
            const thumb = _t0
              ? `<img src="${_t0}" alt="${p.name}" />`
              : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--gray-300)" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/></svg>`;
            return `
            <div class="search-drop-item" onclick="window.location.href='/products?search=${encodeURIComponent(p.name)}'">
              <div class="search-drop-thumb">${thumb}</div>
              <div class="search-drop-info">
                <p class="search-drop-brand">${p.brand || ""}</p>
                <p class="search-drop-name">${p.name}</p>
              </div>
              <span class="search-drop-price">${price} DA</span>
            </div>`;
          })
          .join("");
        dropdown.classList.add("open");
      }

      function toggleMobileSearch(open) {
        const nav = document.getElementById("navSearch");
        const input = document.getElementById("searchInput");
        if (!nav) return;
        const isOpen = typeof open === "boolean" ? open : !nav.classList.contains("mobile-open");
        nav.classList.toggle("mobile-open", isOpen);
        document.body.style.overflow = isOpen ? "hidden" : "";
        if (isOpen) {
          setTimeout(() => input && input.focus(), 60);
        } else if (input) {
          input.value = "";
          const dd = document.getElementById("searchDropdown");
          if (dd) { dd.classList.remove("open"); dd.innerHTML = ""; }
        }
      }

      document.addEventListener("DOMContentLoaded", () => {
        document.getElementById("navSearch")?.addEventListener("click", (e) => {
          if (e.target.id === "navSearch") toggleMobileSearch(false);
        });
        const si = document.getElementById("searchInput");
        if (si) {
          si.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
              const dd = document.getElementById("searchDropdown");
              if (dd) dd.classList.remove("open");
            }
            if (e.key === "Enter") {
              const q = e.target.value.trim();
              if (q)
                window.location.href = `/products?q=${encodeURIComponent(q)}`;
            }
          });
        }
      });

      /* ══════════════════════════════════════════════════════
         MOBILE MENU
      ══════════════════════════════════════════════════════ */
      function toggleMobileMenu() {
        const btn = document.getElementById("hamburgerBtn");
        const menu = document.getElementById("mobileMenu");
        const overlay = document.getElementById("mobileOverlay");
        const isOpen = menu.classList.toggle("open");
        if (overlay) overlay.classList.toggle("open", isOpen);
        btn.classList.toggle("open", isOpen);
        btn.setAttribute("aria-expanded", isOpen);
        document.body.style.overflow = isOpen ? "hidden" : "";
      }

      /* ─────────────────────────────────────────────────────────────
         LANGUAGE DROPDOWN (header) — single compact toggle instead of
         3 separate EN/FR/AR buttons, mainly to save space on mobile
      ───────────────────────────────────────────────────────────── */
      function toggleLangDropdown(e) {
        e.stopPropagation();
        const menu = document.getElementById("langDdMenu");
        if (!menu) return;
        const isOpen = menu.classList.toggle("open");
        e.currentTarget.setAttribute("aria-expanded", isOpen ? "true" : "false");
      }
      document.addEventListener("click", (e) => {
        const wrap = document.getElementById("langSwitch");
        if (wrap && !wrap.contains(e.target)) {
          const menu = document.getElementById("langDdMenu");
          if (menu) menu.classList.remove("open");
          const toggle = wrap.querySelector(".lang-dd-toggle");
          if (toggle) toggle.setAttribute("aria-expanded", "false");
        }
      });

      function toggleMobileCat(btn) {
        const item = btn.closest(".m-cat-item");
        const isOpen = item.classList.contains("open");
        document
          .querySelectorAll(".m-cat-item.open")
          .forEach((el) => el.classList.remove("open"));
        if (!isOpen) item.classList.add("open");
      }

      function toggleMobileSubCat(btn) {
        const item = btn.closest(".m-subsub-cat-item");
        const parent = item.closest(".m-sub");
        const isOpen = item.classList.contains("open");
        if (parent) {
          parent.querySelectorAll(".m-subsub-cat-item.open").forEach((el) => el.classList.remove("open"));
        }
        if (!isOpen) item.classList.add("open");
      }

      /* ══════════════════════════════════════════════════════
         TOAST
      ══════════════════════════════════════════════════════ */
      let toastTimer;
      function showToast(msg) {
        const toast = document.getElementById("toast");
        document.getElementById("toastMsg").textContent = msg;
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
      }

      /* ══════════════════════════════════════════════════════
         I18N
      ══════════════════════════════════════════════════════ */
      const i18n = {
        en: {
          "nav.home": "Home",
          "nav.products": "Products",
          "nav.contact": "Contact",
          "search.placeholder": "Search barbells, plates, gear…",
          "form.firstName": "First Name",
          "form.lastName": "Last Name",
          "form.phone": "Phone Number",
          "form.wilaya": "Wilaya",
          "form.address": "Address (Optional)",
          "form.commune": "Commune",
          "form.deliveryType": "Delivery Type",
          "form.homeDelivery": "Home Delivery",
          "form.officePick": "Office Pickup",
          "form.deliveredDoor": "Delivered to your door",
          "form.pickupOffice": "Pickup at nearest office",
          "form.selectWilaya": "Select wilaya…",
          "form.selectWilayaFirst": "Select wilaya first",
          "form.orderSummary": "Order Summary",
          "form.delivery": "Delivery",
          "form.total": "Total",
          "form.confirmOrder": "CONFIRM ORDER",
          "form.deliveryDetails": "Delivery Details",
          "form.personalInfo": "Personal Information",
          "form.deliveryLocation": "Delivery Location",
          "modal.shade": "Color",
          "modal.size": "Size",
          "checkout.title": "Checkout",
          "checkout.yourOrder": "Your Order",
          "checkout.empty": "Your cart is empty",
          "checkout.goShop": "Continue Shopping",
          "checkout.subtotal": "Subtotal",
          "checkout.stepCart": "Cart",
          "checkout.stepDelivery": "Delivery",
          "checkout.stepConfirm": "Confirmed",
          "breadcrumb.home": "Home",
          "breadcrumb.cart": "Cart",
          "breadcrumb.checkout": "Checkout",
          "detail.bulkLabel": "Wholesale Pricing",
          "detail.bulkNotice": "Ordering 5 or more? Contact us for a special wholesale discount!",
          "section.alsoLike": "You May Also Like",
          "trust.secure": "Secure Checkout",
          "trust.protection": "Buyer Protection",
          "trust.fast": "Fast Delivery",
          "footer.brand.desc":
            "Algeria's destination for premium CrossFit and gym equipment. We bring durable, performance-tested gear directly to your door.",
          "footer.links": "Shop",
          "footer.support": "Support",
          "footer.about": "About TaurusFit",
          "footer.shipping": "Shipping Policy",
          "footer.returns": "Returns",
          "footer.privacy": "Privacy Policy",
          "footer.categories": "Categories",
          "footer.contact": "Send a Message",
          "footer.rights": "All rights reserved.",
          "form.name": "Your Name",
          "form.email": "Email / Phone",
          "form.message": "Message",
          "form.send": "Send Message",
          "shipping.title": "Courier & Shipping",
          "shipping.item1.title": "Nationwide Delivery",
          "shipping.item1.text": "We deliver to all 69 Wilayas across Algeria with care and speed via Imir Logistics.",
          "shipping.item2.title": "Complimentary Shipping",
          "shipping.item2.text": "Orders exceeding 15,000 DA enjoy complimentary shipping. Standard rates apply otherwise.",
          "shipping.item3.title": "Dispatch Timeline",
          "shipping.item3.text": "Your orders are processed within 24 hours. Delivery takes 2-4 business days for major metropolitan hubs.",
          "returns.title": "Returns & Exchange",
          "returns.item1.title": "Exchanges & Returns",
          "returns.item1.text": "We offer a 7-day return policy for unopened items in their original packaging with intact seals.",
          "returns.item2.title": "Easy Support",
          "returns.item2.text": "Contact us to initiate a return. We will arrange the courier return for you.",
          "returns.item3.title": "TaurusFit Credit",
          "returns.item3.text": "Following inspection, we issue store credit, exchanges, or refunds, ensuring your satisfaction.",
          "toast.sent": "Your message has been sent to our team.",
          "search.cancel": "Cancel",
          "success.title": "Order Placed!",
          "success.follow": "Follow us on social media",
          "success.back": "Back to Products",
        },
        fr: {
          "nav.home": "Accueil",
          "nav.products": "Produits",
          "nav.contact": "Contact",
          "search.placeholder": "Rechercher barres, disques, équipement…",
          "form.firstName": "Prénom",
          "form.lastName": "Nom",
          "form.phone": "Numéro de téléphone",
          "form.wilaya": "Wilaya",
          "form.address": "Adresse (Facultatif)",
          "form.commune": "Commune",
          "form.deliveryType": "Type de livraison",
          "form.homeDelivery": "Livraison à domicile",
          "form.officePick": "Retrait en bureau",
          "form.deliveredDoor": "Livré chez vous",
          "form.pickupOffice": "Retrait au bureau le plus proche",
          "form.selectWilaya": "Choisir la wilaya…",
          "form.selectWilayaFirst": "Choisir une wilaya d'abord",
          "form.orderSummary": "Récapitulatif",
          "form.delivery": "Livraison",
          "form.total": "Total",
          "form.confirmOrder": "CONFIRMER LA COMMANDE",
          "form.deliveryDetails": "Détails de livraison",
          "form.personalInfo": "Informations Personnelles",
          "form.deliveryLocation": "Lieu de Livraison",
          "modal.shade": "Couleur",
          "modal.size": "Taille",
          "checkout.title": "Passer la commande",
          "checkout.yourOrder": "Votre Commande",
          "checkout.empty": "Votre panier est vide",
          "checkout.goShop": "Continuer vos achats",
          "checkout.subtotal": "Sous-total",
          "checkout.stepCart": "Panier",
          "checkout.stepDelivery": "Livraison",
          "checkout.stepConfirm": "Confirmée",
          "breadcrumb.home": "Accueil",
          "breadcrumb.cart": "Panier",
          "breadcrumb.checkout": "Commande",
          "detail.bulkLabel": "Prix de Gros",
          "detail.bulkNotice": "Vous en commandez 5 ou plus ? Contactez-nous pour une remise spéciale !",
          "section.alsoLike": "Vous Aimerez Aussi",
          "trust.secure": "Paiement Sécurisé",
          "trust.protection": "Protection Acheteur",
          "trust.fast": "Livraison Rapide",
          "footer.brand.desc":
            "La destination en Algérie pour un équipement CrossFit et musculation premium. Nous livrons du matériel durable et performant directement à votre porte.",
          "footer.links": "Boutique",
          "footer.support": "Assistance",
          "footer.about": "À propos de TaurusFit",
          "footer.shipping": "Livraison",
          "footer.returns": "Retours",
          "footer.privacy": "Politique de Confidentialité",
          "footer.categories": "Catégories",
          "footer.contact": "Envoyer un message",
          "footer.rights": "Tous droits réservés.",
          "form.name": "Votre nom",
          "form.email": "Email / Téléphone",
          "form.message": "Message",
          "form.send": "Envoyer",
          "shipping.title": "Livraison & Expédition",
          "shipping.item1.title": "Livraison Nationale",
          "shipping.item1.text": "Nous livrons dans les 69 wilayas d'Algérie avec une attention particulière via Imir Logistics.",
          "shipping.item2.title": "Livraison Offerte",
          "shipping.item2.text": "Les commandes de plus de 15 000 DA bénéficient de la livraison offerte. Des tarifs standards s'appliquent sinon.",
          "shipping.item3.title": "Délais de Livraison",
          "shipping.item3.text": "Les commandes sont traitées sous 24h et livrées sous 2 à 4 jours ouvrables pour les grandes villes.",
          "returns.title": "Retours & Échanges",
          "returns.item1.title": "Politique de Retour",
          "returns.item1.text": "Vous disposez de 7 jours pour retourner un produit non ouvert dans son emballage d'origine, avec scellé intact.",
          "returns.item2.title": "Assistance Dédiée",
          "returns.item2.text": "Contactez-nous pour lancer un retour. Nous organiserons le retour par coursier à votre convenance.",
          "returns.item3.title": "Crédit TaurusFit",
          "returns.item3.text": "Après vérification, nous procédons à un échange ou à l'émission d'un crédit boutique pour votre entière satisfaction.",
          "toast.sent": "Votre message a été transmis à notre équipe.",
          "search.cancel": "Annuler",
          "success.title": "Commande Passée !",
          "success.follow": "Suivez-nous sur les réseaux sociaux",
          "success.back": "Retour aux Produits",
        },
        ar: {
          "nav.home": "الرئيسية",
          "nav.products": "المنتجات",
          "nav.contact": "اتصل بنا",
          "search.placeholder": "ابحث عن بارات وأقراص ومعدات…",
          "form.firstName": "الاسم الأول",
          "form.lastName": "اللقب",
          "form.phone": "رقم الهاتف",
          "form.wilaya": "الولاية",
          "form.address": "العنوان (اختياري)",
          "form.commune": "البلدية",
          "form.deliveryType": "نوع التوصيل",
          "form.homeDelivery": "توصيل للمنزل",
          "form.officePick": "استلام من المكتب",
          "form.deliveredDoor": "يُوصَل إلى بابك",
          "form.pickupOffice": "استلام من أقرب مكتب",
          "form.selectWilaya": "اختر الولاية…",
          "form.selectWilayaFirst": "اختر الولاية أولاً",
          "form.orderSummary": "ملخص الطلب",
          "form.delivery": "التوصيل",
          "form.total": "الإجمالي",
          "form.confirmOrder": "تأكيد الطلب",
          "form.deliveryDetails": "تفاصيل التوصيل",
          "form.personalInfo": "المعلومات الشخصية",
          "form.deliveryLocation": "مكان التوصيل",
          "modal.shade": "اللون",
          "modal.size": "المقاس",
          "checkout.title": "إتمام الطلب",
          "checkout.yourOrder": "طلبك",
          "checkout.empty": "سلتك فارغة",
          "checkout.goShop": "متابعة التسوق",
          "checkout.subtotal": "المجموع الفرعي",
          "checkout.stepCart": "السلة",
          "checkout.stepDelivery": "التوصيل",
          "checkout.stepConfirm": "مؤكد",
          "breadcrumb.home": "الرئيسية",
          "breadcrumb.cart": "السلة",
          "breadcrumb.checkout": "الطلب",
          "detail.bulkLabel": "أسعار الجملة",
          "detail.bulkNotice": "تطلب 5 قطع أو أكثر؟ تواصل معنا للحصول على خصم خاص للجملة!",
          "section.alsoLike": "قد يعجبك أيضًا",
          "trust.secure": "دفع آمن",
          "trust.protection": "حماية المشتري",
          "trust.fast": "توصيل سريع",
          "footer.brand.desc":
            "وجهتك في الجزائر لمعدات كروسفت ورياضة عالية الجودة. نوصل لك عتادًا متينًا ومختبرًا مباشرة إلى بابك.",
          "footer.links": "المتجر",
          "footer.support": "الدعم",
          "footer.about": "عن تاوروس فيت",
          "footer.shipping": "سياسة الشحن",
          "footer.returns": "الإرجاع",
          "footer.privacy": "سياسة الخصوصية",
          "footer.categories": "الفئات",
          "footer.contact": "أرسل رسالة",
          "footer.rights": "جميع الحقوق محفوظة.",
          "form.name": "الاسم الكامل",
          "form.email": "البريد الإلكتروني / الهاتف",
          "form.message": "الرسالة",
          "form.send": "إرسال",
          "shipping.title": "التوصيل والشحن",
          "shipping.item1.title": "توصيل وطني",
          "shipping.item1.text": "نوصل إلى جميع الولايات الـ69 في الجزائر بعناية وسرعة عبر Imir Logistics.",
          "shipping.item2.title": "شحن مجاني",
          "shipping.item2.text": "الطلبات التي تتجاوز 15,000 دج تستفيد من شحن مجاني. تُطبَّق أسعار عادية غير ذلك.",
          "shipping.item3.title": "مدة المعالجة",
          "shipping.item3.text": "تتم معالجة طلباتك خلال 24 ساعة. يستغرق التوصيل من 2 إلى 4 أيام عمل للمدن الكبرى.",
          "returns.title": "الإرجاع والاستبدال",
          "returns.item1.title": "سياسة الإرجاع",
          "returns.item1.text": "لديك 7 أيام لإرجاع منتج غير مفتوح في عبوته الأصلية وبختمه سليمًا.",
          "returns.item2.title": "دعم سهل",
          "returns.item2.text": "تواصل معنا لبدء عملية الإرجاع. سننظم استرجاع الطرد نيابة عنك.",
          "returns.item3.title": "رصيد تاوروس فيت",
          "returns.item3.text": "بعد الفحص، نقدم رصيدًا في المتجر أو استبدالًا أو استرجاعًا لضمان رضاك التام.",
          "toast.sent": "تم إرسال رسالتك إلى فريقنا.",
          "search.cancel": "إلغاء",
          "success.title": "تم تأكيد الطلب!",
          "success.follow": "تابعنا على مواقع التواصل الاجتماعي",
          "success.back": "العودة إلى المنتجات",
        },
      };

      let currentLang = "fr";
      function successMessage(firstName, itemCount, total) {
        const totalStr = total.toLocaleString("fr-DZ");
        if (currentLang === "ar") {
          return `شكراً ${firstName}! طلبك يتضمن ${itemCount} منتج — المجموع: ${totalStr} د.ج. سنتصل بك قريباً للتأكيد.`;
        }
        if (currentLang === "fr") {
          return `Merci ${firstName} ! Votre commande de ${itemCount} article${itemCount !== 1 ? "s" : ""} — Total : ${totalStr} DA. Nous vous appellerons bientôt pour confirmer.`;
        }
        return `Thank you ${firstName}! Your order of ${itemCount} item${itemCount !== 1 ? "s" : ""} — Total: ${totalStr} DA. We'll call you shortly to confirm.`;
      }
      function prodName(p) {
        if (!p) return "";
        const key = "name" + currentLang.charAt(0).toUpperCase() + currentLang.slice(1);
        return p[key] || p.nameEn || p.name || "";
      }
      function varLabel(v, i) {
        if (typeof v !== "object" || v === null) return String(v);
        if (v.weight) return `${v.weight}${v.unit || ""}`;
        const key = "label" + currentLang.charAt(0).toUpperCase() + currentLang.slice(1);
        return v[key] || v.labelEn || v.label || v.name || `Option ${(i || 0) + 1}`;
      }
      function shadeName(f) {
        if (!f) return "";
        if (typeof f !== "object") return String(f);
        const key = "name" + currentLang.charAt(0).toUpperCase() + currentLang.slice(1);
        return f[key] || f.nameEn || f.name || "";
      }
      function switchLang(lang) {
        localStorage.setItem("bybens_lang", lang);
        if (window.updateAnnouncementLang) window.updateAnnouncementLang(lang);
        currentLang = lang;
        const t = i18n[lang];
        const isRtl = lang === "ar";
        document.documentElement.lang = lang;
        document.documentElement.dir = isRtl ? "rtl" : "ltr";
        document.body.classList.toggle("lang-ar", isRtl);
        document.querySelectorAll("[data-i18n]").forEach((el) => {
          const key = el.getAttribute("data-i18n");
          if (t[key] !== undefined) {
            if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
              el.placeholder = t[key];
            } else el.textContent = t[key];
          }
        });
        document.querySelectorAll(".lang-btn").forEach((btn) => {
          btn.classList.toggle("active", btn.dataset.lang === lang);
        });

        // Sync + close the header language dropdown
        const langDdCurrent = document.getElementById("langDdCurrent");
        if (langDdCurrent) langDdCurrent.textContent = lang.toUpperCase();
        const langDdMenu = document.getElementById("langDdMenu");
        if (langDdMenu) {
          langDdMenu.classList.remove("open");
          const toggle = langDdMenu.previousElementSibling;
          if (toggle) toggle.setAttribute("aria-expanded", "false");
        }

        const wt = document.getElementById("wilayaTrigger");
        if (wt && wt.classList.contains("placeholder"))
          document.getElementById("wilayaLabel").textContent =
            t["form.selectWilaya"] || "Select wilaya…";
        const ct = document.getElementById("communeTrigger");
        if (ct && ct.classList.contains("placeholder")) {
          const dis = ct.getAttribute("aria-disabled") === "true";
          document.getElementById("communeLabel").textContent = dis
            ? t["form.selectWilayaFirst"] || "Select wilaya first"
            : t["form.selectWilaya"] || "Select commune…";
        }
        sanitizeFooterAndModals(lang);
        // Re-render checkout items to update translated empty state if needed
        renderCheckoutItems();
      }

      function sanitizeFooterAndModals(lang) {
        const footerText = document.querySelector('.footer-bottom p');
        if (footerText) {
          const year = new Date().getFullYear();
          footerText.innerHTML = lang === 'fr'
            ? `© ${year} TaurusFit Algérie. Tous droits réservés.`
            : lang === 'ar'
            ? `© ${year} تاوروس فيت الجزائر. جميع الحقوق محفوظة.`
            : `© ${year} TaurusFit Algeria. All rights reserved.`;
        }
        document.querySelectorAll('.about-brand').forEach((brand) => { brand.innerHTML = `TAURUS<span>FIT</span>`; });
        document.querySelectorAll('.about-sub').forEach((sub) => { sub.textContent = 'TaurusFit'; });
      }

      /* ══════════════════════════════════════════════════════
         SCROLL
      ══════════════════════════════════════════════════════ */
      window.addEventListener(
        "scroll",
        () => {
          document
            .getElementById("scrollTop")
            .classList.toggle("visible", window.scrollY > 400);
        },
        { passive: true },
      );

      (function () {
        var bar = document.getElementById('scroll-progress');
        if (!bar) return;
        window.addEventListener('scroll', function () {
          var scrolled = (window.scrollY / (document.body.scrollHeight - window.innerHeight)) * 100;
          bar.style.width = Math.min(scrolled, 100) + '%';
        }, { passive: true });
      })();

      /* ══════════════════════════════════════════════════════
         INIT
      ══════════════════════════════════════════════════════ */
      document.addEventListener("DOMContentLoaded", () => {
        cartUpdateBadge();
        renderCheckoutItems();
        loadData();
        updateBulkNoticeVisibility(); // Initial check for bulk notice

        // Auto-fill from user account
        const user = JSON.parse(localStorage.getItem('bybens_user'));
        if (user) {
          document.getElementById('firstName').value = user.firstName || '';
          document.getElementById('lastName').value = user.lastName || '';
          document.getElementById('phone').value = user.phone || '';
          document.getElementById('address').value = user.address || '';
        }

        const savedLang = localStorage.getItem("bybens_lang") || "fr";
        // Merge content.js into i18n
        if (window.BYBENS_CONTENT) {
          ["en", "fr"].forEach(function(lang) {
            if (window.BYBENS_CONTENT[lang]) Object.assign(i18n[lang], window.BYBENS_CONTENT[lang]);
          });
        }
        if (savedLang !== "fr") switchLang(savedLang);
      });
