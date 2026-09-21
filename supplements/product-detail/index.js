      /* ══════════════════════════════════════════════════════
         CONFIG
      ══════════════════════════════════════════════════════ */
      const SUPABASE_URL = window.SUPABASE_URL;
      const SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY;
      const PAGE_LOAD_TIME = Date.now(); // used for bot timing check
      // getInitialData is provided by supabase-client.js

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

      let _allCategories = [];
      let _allSubCategories = [];
      let _allSubSubCategories = [];
      let _allProducts = [];
      let _deliveryPrices = [];
      let _bundleId = null;
      let _topSoldIds = [];
      let selectedProduct = null;

      function computeTopSoldIds(orders, prods) {
        const qty = {};
        orders.forEach((o) =>
          (o.items || []).forEach((it) => {
            const name = (it.name || "").split(" (")[0].trim().toLowerCase();
            if (name) qty[name] = (qty[name] || 0) + (Number(it.qty) || 1);
          }),
        );
        const top3 = Object.entries(qty)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([n]) => n);
        const ids = [];
        top3.forEach((name) => {
          const p = prods.find((x) => x.name.toLowerCase().trim() === name);
          if (p && !ids.includes(p.id)) ids.push(p.id);
        });
        return ids;
      }

      function computeBadge(p, bundleId, topSoldIds) {
        if (Number(p.stock) <= 0) return { type: "oos", label: "OUT OF STOCK" };
        if (topSoldIds && topSoldIds.includes(p.id))
          return { type: "hot", label: "HOT" };
        if (bundleId && p.id === bundleId)
          return { type: "bundle", label: "BUNDLE" };
        if (p.createdAt) {
          const c = new Date(p.createdAt),
            n = new Date();
          if (c.toDateString() === n.toDateString())
            return { type: "new", label: "NEW" };
        }
        const disc = p.discount || 0;
        if (disc > 0) return { type: "promo", label: "PROMO" };
        return null;
      }
      let selectedVariantIndex = 0;
      let selectedFlavor = "";
      let _productFlavorObjs = [];
      let selectedDelivery = "home";
      let selectedQty = 1;
      let _storeSettings = {};

      function isFreeDelivery(subtotal) {
        if (_storeSettings.all_free_delivery === "true") return true;
        if (selectedProduct && selectedProduct.freeDelivery) return true;
        const threshold = parseFloat(_storeSettings.free_delivery_threshold);
        if (!isNaN(threshold) && threshold > 0 && subtotal >= threshold) return true;
        return false;
      }

      function getDeliveryCost() {
        if (selectedWilayaCode && _deliveryPrices.length) {
          const wilayaName = WILAYAS[selectedWilayaCode]
            ? WILAYAS[selectedWilayaCode].name.trim().toLowerCase()
            : "";
          const code = selectedWilayaCode.replace(/^0+/, ""); // "01" → "1"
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
      /* ── HELPERS ── */
      /**
       * Safely parse a value that might be:
       *   - already an Array
       *   - a JSON string like '[{"weight":"1kg","price":3500}]'
       *   - a comma-separated plain string (old format)
       *   - empty / null
       */
      function parseField(val) {
        if (!val) return [];
        if (Array.isArray(val)) return val;
        const s = String(val).trim();
        if (s === "" || s === "[]") return [];
        // Try JSON first
        if (s.startsWith("[")) {
          try {
            return JSON.parse(s);
          } catch (e) {}
        }
        // Fallback: treat as comma-separated plain strings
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

      /* ── CATEGORY NAV — populates the hamburger sidebar only ── */
      function renderCatNav(cats, subs, subSubs) {
        const mobile = document.getElementById("mobileCatItems");
        if (!mobile) return;
        const chevron = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg>`;
        const viewAllLabel = currentLang === "ar" ? "الكل" : currentLang === "fr" ? "Tout voir" : "View All";
        mobile.innerHTML = cats.map((cat) => {
          const catSubs = subs.filter(
            (s) => Array.isArray(s.categoryIds) && s.categoryIds.includes(cat.id),
          );
          if (catSubs.length === 0) {
            return `<a href="/products?cat=${encodeURIComponent(cat.id)}" class="m-link">${catName(cat)}</a>`;
          }
          return `
            <div class="m-cat-item">
              <button class="m-link m-cat-toggle" onclick="toggleMobileCat(this)">
                <span>${catName(cat)}</span> ${chevron}
              </button>
              <div class="m-sub">
                <a href="/products?cat=${encodeURIComponent(cat.id)}" class="m-sub-link m-sub-all">${catName(cat)} — ${viewAllLabel}</a>
                ${catSubs.map((s) => {
                  const subSubItems = (subSubs || []).filter((ss) => Array.isArray(ss.subCategoryIds) && ss.subCategoryIds.includes(s.id));
                  if (subSubItems.length === 0) {
                    return `<a href="/products?sub=${encodeURIComponent(s.id)}" class="m-sub-link">${catName(s)}</a>`;
                  }
                  return `
                    <div class="m-subsub-cat-item">
                      <button class="m-sub-link m-subsub-toggle" onclick="toggleMobileSubCat(this)">
                        <span>${catName(s)}</span> ${chevron}
                      </button>
                      <div class="m-subsub">
                        <a href="/products?sub=${encodeURIComponent(s.id)}" class="m-subsub-link m-subsub-all">${catName(s)} — ${viewAllLabel}</a>
                        ${subSubItems.map((ss) => `<a href="/products?subsub=${encodeURIComponent(ss.id)}" class="m-subsub-link">${catName(ss)}</a>`).join("")}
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

      /* ── LOAD PRODUCT DATA ── */
      async function loadProductData() {
        try {
          const params = new URLSearchParams(window.location.search);
          const productId = params.get("id");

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
          // Direct fetch bypasses edge cache — always up-to-date
          _storeSettings = {};
          if (Array.isArray(rawSettings)) rawSettings.forEach(r => { _storeSettings[r.key] = r.value; });
          else _storeSettings = res.settings || {};
          const bundle = res.bundle || {};
          if (bundle.bundleId) _bundleId = bundle.bundleId;

          renderCatNav(_allCategories, _allSubCategories, _allSubSubCategories);

          if (res.products && res.products.length) {
            const products = res.products;
            _allProducts = products;
            if (Array.isArray(res.orders))
              _topSoldIds = computeTopSoldIds(res.orders, products);
            const p =
              (productId ? products.find((x) => x.id === productId) : null) ||
              products[0];
            if (p) {
              // Fetch description for this product only
              try {
                const detailRes = await fetch(
                  `${SUPABASE_URL}/rest/v1/products?select=description&id=eq.${p.id}`,
                  { headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY } }
                );
                if (detailRes.ok) {
                  const detail = await detailRes.json();
                  if (detail && detail[0]) {
                    p.description = detail[0].description || "";
                  }
                }
              } catch (e) { /* non-critical, page still works */ }
              selectedProduct = p;
              renderProduct();
              // FIX: updateSummary AFTER renderProduct sets selectedVariantIndex & selectedFlavor
              updateSummary();

              // ── Facebook Pixel ──
              if (window.TaurusPixel) {
                window.TaurusPixel.init(_storeSettings);
                window.TaurusPixel.trackViewContent(p);
              }

              // ── Footer categories (max 6) ──
              const footerList = document.getElementById("footerCategoryList");
              if (footerList) {
                footerList.innerHTML = _allCategories
                  .slice(0, 6)
                  .map((cat) => `<li><a href="/products?cat=${encodeURIComponent(cat.id)}">${cat.name}</a></li>`)
                  .join("");
              }
            }
            renderAlsoLike();
          }
        } catch (err) {
          console.error("Failed to load product data:", err);
          hideLoader();
          var section = document.querySelector(".product-detail-section");
          if (section) {
            section.innerHTML = [
              '<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;',
              'min-height:40vh;gap:16px;padding:40px 20px;text-align:center;">',
              '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#ad0000" stroke-width="1.5">',
              '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/>',
              '<line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
              '<p style="font-family:var(--font-body);font-size:1rem;color:var(--gray-600);margin:0;">',
              'Unable to load product. Please check your connection and try again.</p>',
              '<button onclick="location.reload()" style="margin-top:8px;padding:12px 28px;',
              'background:var(--red);color:#fff;border:none;border-radius:8px;',
              'font-family:var(--font-body);font-size:0.95rem;font-weight:600;cursor:pointer;">',
              'Try Again</button></div>'
            ].join('');
          }
          return;
        }
        hideLoader();
      }

      function renderAlsoLike() {
        const grid = document.getElementById("alsoLikeGrid");
        if (!grid || !_allProducts.length) return;
        const others = _allProducts.filter(
          (p) =>
            p.status !== "inactive" &&
            (!selectedProduct || p.id !== selectedProduct.id),
        );
        // shuffle and take 4
        const picked = others
          .map((p) => ({ p, sort: Math.random() }))
          .sort((a, b) => a.sort - b.sort)
          .slice(0, 4)
          .map((x) => x.p);

        grid.innerHTML = picked
          .map((p) => {
            const price =
              p.variants && p.variants.length
                ? typeof p.variants[0] === "object"
                  ? p.variants[0].price
                  : 0
                : 0;
            const _alsoImgs = Array.isArray(p.imageUrl)
              ? p.imageUrl
              : p.imageUrl
                ? [p.imageUrl]
                : [];
            const img = _alsoImgs[0]
              ? `<img src="${_alsoImgs[0]}" alt="${p.name}" class="img-primary" />${_alsoImgs[1] ? `<img src="${_alsoImgs[1]}" alt="${p.name}" class="img-hover" />` : ""}`
              : `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--gray-200)" stroke-width="1"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/></svg>`;
            const badge = computeBadge(p, _bundleId, _topSoldIds);
            const _alsoOos = Number(p.stock) <= 0;
            const _alsoStockLabel = _alsoOos
              ? `<span class="also-card-stock out-stock">Out of Stock</span>`
              : Number(p.stock) <= 5
                ? `<span class="also-card-stock low-stock">Only ${p.stock} left</span>`
                : `<span class="also-card-stock in-stock">In Stock</span>`;
            const _alsoBrand = prodBrand(p);
            const _alsoDesc = prodDesc(p);
            return `
            <div class="also-card" onclick="window.location.href='/product-detail?id=${p.id}'" style="cursor:pointer">
              <div class="also-card-img">${img}${badge ? `<span class="product-badge badge-${badge.type}">${badge.label}</span>` : ""}</div>
              <div class="also-card-body">
                ${_alsoBrand ? `<div class="also-card-brand">${_alsoBrand}</div>` : ""}
                <div class="also-card-name">${p.name}</div>
                ${_alsoDesc ? `<div class="also-card-desc">${_alsoDesc}</div>` : ""}
                <div class="also-card-price">${price ? price.toLocaleString("fr-DZ") + " " + " DA" : ""}</div>
                ${_alsoStockLabel}
                <div class="also-card-actions">
                  ${
                    Number(p.stock) <= 0
                      ? `<button class="also-btn-cart" disabled style="opacity:0.45;cursor:not-allowed">Out of Stock</button>`
                      : `<button class="also-btn-cart" onclick="event.stopPropagation();openAddToCartModal('${p.id}')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
                    Add to Cart
                  </button>`
                  }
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

      /* ── RENDER PRODUCT ──
         FIX: Normalise variants/flavors with parseField() BEFORE reading them,
         then set selectedVariantIndex=0 and selectedFlavor before updateSummary()
      ── */
      function switchProductImg(url, thumbEl) {
        document.getElementById("productMainImg").src = url;
        document
          .querySelectorAll(".gallery-thumb")
          .forEach((t) => t.classList.remove("active"));
        thumbEl.classList.add("active");
      }

      function renderProduct() {
        const p = selectedProduct;

        // Normalise all array fields
        p.variants = parseField(p.variants);
        p.flavors = parseField(p.flavors);
        p.categoryIds = parseField(p.categoryIds);
        p.subCategoryIds = parseField(p.subCategoryIds);

        document.title = `${prodName(p)} – TaurusFit`;
        document.getElementById("breadcrumbName").textContent = prodName(p);
        document.getElementById("productBrand").textContent = prodBrand(p);
        document.getElementById("productName").textContent = prodName(p);

        // Image
        const imgWrap = document.getElementById("productImgWrap");
        imgWrap.onclick = openImagePopup;
        const thumbsEl = document.getElementById("galleryThumbs");
        const _imgs = Array.isArray(p.imageUrl)
          ? p.imageUrl
          : p.imageUrl
            ? [p.imageUrl]
            : [];
        imgWrap.querySelector(".placeholder-img-wrap")?.remove();
        imgWrap.querySelectorAll("img").forEach((el) => el.remove());
        if (_imgs.length > 0) {
          const mainImg = document.createElement("img");
          mainImg.src = _imgs[0];
          mainImg.alt = p.name;
          mainImg.id = "productMainImg";
          mainImg.style.cssText = "width:100%;height:100%;object-fit:cover;";
          imgWrap.appendChild(mainImg);
          if (_imgs.length > 1) {
            thumbsEl.innerHTML = _imgs
              .map(
                (url, i) =>
                  `<div class="gallery-thumb${i === 0 ? " active" : ""}" onclick="switchProductImg('${url.replace(/'/g, "\\'")}',this)"><img src="${url}" alt="" /></div>`,
              )
              .join("");
            thumbsEl.style.display = "flex";
          } else {
            thumbsEl.style.display = "none";
          }
        }

        // Category tags
        const catEl = document.getElementById("productCategories");
        const tags = [];
        if (p.categoryIds.length) {
          p.categoryIds.forEach((cid) => {
            const cat = _allCategories.find((c) => c.id === cid);
            if (cat)
              tags.push(`<span class="cat-tag primary">${catName(cat)}</span>`);
          });
        }
        if (p.subCategoryIds.length) {
          p.subCategoryIds.forEach((sid) => {
            const sub = _allSubCategories.find((s) => s.id === sid);
            if (sub) tags.push(`<span class="cat-tag">${catName(sub)}</span>`);
          });
        }
        catEl.innerHTML = tags.join("");
        catEl.style.display = tags.length ? "flex" : "none";

        // Description
        document.getElementById("productDescription").innerHTML =
          prodDesc(p) ||
          `${prodName(p)} by ${prodBrand(p)} — a TaurusFit performance gear product.`;

        // ── VARIANTS (weight/size) pills ──
        const weightGroup = document.getElementById("weightGroup");
        const weightPills = document.getElementById("weightPills");
        selectedVariantIndex = 0;

        // Normalise flavors globally (used by renderFlavorPills)
        _productFlavorObjs = (p.flavors || [])
          .map((f) =>
            typeof f === "object" && f !== null
              ? { name: f.name || f.nameEn || f.label || "", nameEn: f.nameEn || f.name || "", nameFr: f.nameFr || "", nameAr: f.nameAr || "", qty: f.qty || 0 }
              : { name: String(f), nameEn: String(f), nameFr: "", nameAr: "", qty: 0 },
          )
          .filter((fo) => fo.name);

        if (p.variants && p.variants.length > 0) {
          weightGroup.style.display = "";
          const hasNewStock = p.variants.some(
            (v) => typeof v === "object" && v.stock !== undefined,
          );
          weightPills.innerHTML = p.variants
            .map((v, i) => {
              const label = varLabel(v, i);
              const oos =
                hasNewStock &&
                typeof v === "object" &&
                v.stock !== undefined &&
                v.stock <= 0;
              return `<div class="variant-pill${i === 0 && !oos ? " active" : ""}${oos ? " variant-pill-oos" : ""}" ${oos ? "" : `onclick="selectVariant(this,${i})"`}>${label}</div>`;
            })
            .join("");
          // If first variant is OOS, auto-select first available
          if (p.variants[0] && p.variants[0].stock <= 0 && hasNewStock) {
            const firstAvailIdx = p.variants.findIndex(
              (v) => typeof v === "object" && v.stock > 0,
            );
            if (firstAvailIdx > 0) {
              selectedVariantIndex = firstAvailIdx;
              weightPills
                .querySelectorAll(".variant-pill")
                [firstAvailIdx]?.classList.add("active");
            }
          }
        } else {
          weightGroup.style.display = "none";
        }

        // ── FLAVORS ──
        renderFlavorPills();

        // ── PRICE ──
        updatePriceDisplay();

        // ── BADGE ──
        const badgeEl = document.getElementById("productBadge");
        const discount = Number(p.discount) || 0;
        const outOfStock = Number(p.stock) <= 0;
        let badge = null;
        if (outOfStock) badge = "oos";
        else if (discount > 0) badge = "sale";
        else if (
          p.createdAt &&
          Date.now() - new Date(p.createdAt).getTime() < 30 * 24 * 3600 * 1000
        )
          badge = "new";
        else if (Number(p.stock) <= 5) badge = "hot";

        if (badge) {
          badgeEl.textContent =
            badge === "oos" ? "OUT OF STOCK" : badge.toUpperCase();
          badgeEl.className = `product-badge badge-${badge}`;
          badgeEl.style.display = "";
        } else {
          badgeEl.style.display = "none";
        }

        // ── OUT OF STOCK: disable order buttons ──
        const btnCart = document.querySelector(".btn-add-to-cart-detail");
        const btnOrder = document.querySelector(".btn-order");
        let oosNotice = document.getElementById("oosNotice");
        if (outOfStock) {
          if (btnCart) btnCart.disabled = true;
          if (btnOrder) btnOrder.disabled = true;
          if (!oosNotice) {
            oosNotice = document.createElement("div");
            oosNotice.id = "oosNotice";
            oosNotice.className = "oos-notice";
            oosNotice.textContent = "This product is currently out of stock";
            btnCart && btnCart.parentNode.insertBefore(oosNotice, btnCart);
          }
          oosNotice.style.display = "";
        } else {
          if (btnCart) btnCart.disabled = false;
          if (btnOrder) btnOrder.disabled = false;
          if (oosNotice) oosNotice.style.display = "none";
        }

      }

      /* ── Update just the price display (not summary) ── */
      function updatePriceDisplay() {
        const p = selectedProduct;
        const variants = parseField(p.variants);
        const v = variants[selectedVariantIndex];
        const basePrice = v ? Number(v.price) || 0 : 0;
        const discount = Number(p.discount) || 0;
        const currentPrice =
          discount > 0
            ? Math.round(basePrice * (1 - discount / 100))
            : basePrice;

        document.getElementById("productPrice").textContent =
          currentPrice.toLocaleString("fr-DZ") + " " + " DA";

        const oldPriceEl = document.getElementById("productOldPrice");
        const saveEl = document.getElementById("productSave");
        if (discount > 0 && basePrice > 0) {
          oldPriceEl.textContent = basePrice.toLocaleString("fr-DZ") + " " + " DA";
          oldPriceEl.style.display = "";
          saveEl.textContent = `-${discount}%`;
          saveEl.style.display = "";
        } else {
          oldPriceEl.style.display = "none";
          saveEl.style.display = "none";
        }
      }

      /* ── Stock helpers ── */
      function getCurrentStock() {
        const p = selectedProduct;
        if (!p) return 0;
        const variants = parseField(p.variants);
        const v = variants[selectedVariantIndex];
        if (v && typeof v === "object") {
          // New system: variant has flavorStock per flavor
          if (v.flavorStock && selectedFlavor) {
            return Number(v.flavorStock[selectedFlavor]) || 0;
          }
          // New system: variant has stock (no flavors)
          if (v.stock !== undefined && !selectedFlavor) {
            return Number(v.stock) || 0;
          }
        }
        // Old system: flavor.qty or global stock
        if (selectedFlavor && _productFlavorObjs.length > 0) {
          const fo = _productFlavorObjs.find((f) => f.name === selectedFlavor);
          if (fo && fo.qty > 0) return fo.qty;
        }
        return Number(p.stock) || 0;
      }

      function renderFlavorPills() {
        const p = selectedProduct;
        const flavorGroup = document.getElementById("flavorGroup");
        const flavorPills = document.getElementById("flavorPills");

        if (!_productFlavorObjs.length) {
          flavorGroup.style.display = "none";
          selectedFlavor = "";
          document.getElementById("productFlavor").textContent = "";
          return;
        }

        flavorGroup.style.display = "";
        const variants = parseField(p.variants);
        const v = variants[selectedVariantIndex];
        const hasFlavorStock =
          v && typeof v === "object" && v.flavorStock !== undefined;
        const hasOldQty =
          !hasFlavorStock && _productFlavorObjs.some((fo) => fo.qty > 0);

        const isOOS = (fo) => {
          if (hasFlavorStock)
            return (
              v.flavorStock[fo.name] !== undefined &&
              v.flavorStock[fo.name] <= 0
            );
          if (hasOldQty) return fo.qty <= 0;
          return false;
        };

        // Pick first available flavor
        const firstAvail =
          _productFlavorObjs.find((fo) => !isOOS(fo)) || _productFlavorObjs[0];
        if (!selectedFlavor || isOOS({ name: selectedFlavor })) {
          selectedFlavor = firstAvail.name;
          document.getElementById("productFlavor").textContent = shadeName(firstAvail);
        }

        flavorPills.innerHTML = _productFlavorObjs
          .map((fo) => {
            const oos = isOOS(fo);
            const active = fo.name === selectedFlavor;
            return `<div class="variant-pill${active ? " active" : ""}${oos ? " variant-pill-oos" : ""}" ${oos ? "" : `onclick="selectFlavor(this,'${fo.name.replace(/'/g, "\\'")}')"`}>${shadeName(fo)}</div>`;
          })
          .join("");
      }

      function selectVariant(el, idx) {
        selectedVariantIndex = idx;
        document
          .querySelectorAll("#weightPills .variant-pill")
          .forEach((p) => p.classList.remove("active"));
        el.classList.add("active");
        renderFlavorPills(); // re-evaluate OOS flavors for this variant
        // Clamp quantity to new variant stock
        const max = Math.min(5, getCurrentStock());
        let adjusted = false;
        if (selectedQty > max) {
          selectedQty = Math.max(1, max);
          adjusted = true;
        }
        const valEl = document.getElementById("qtyValue");
        valEl.textContent = selectedQty;
        if (adjusted) {
          valEl.classList.remove("qty-adjusted");
          void valEl.offsetWidth; // trigger reflow
          valEl.classList.add("qty-adjusted");
        }

        updatePriceDisplay();
        updateSummary();
      }

      let currentPopupImgIdx = 0;
      function openImagePopup() {
        const p = selectedProduct;
        if (!p) return;
        const mainImg = document.getElementById("productMainImg");
        if (!mainImg) return;
        
        const imgs = Array.isArray(p.imageUrl) ? p.imageUrl : (p.imageUrl ? [p.imageUrl] : []);
        // Identify index of current main image
        currentPopupImgIdx = imgs.indexOf(mainImg.getAttribute('src'));
        if (currentPopupImgIdx === -1) {
          currentPopupImgIdx = imgs.findIndex(url => mainImg.src.endsWith(url));
          if (currentPopupImgIdx === -1) currentPopupImgIdx = 0;
        }

        const overlay = document.getElementById("imgPopupOverlay");
        const content = document.getElementById("imgPopupContent");
        content.src = imgs[currentPopupImgIdx];
        overlay.classList.add("open");
        document.body.style.overflow = "hidden";
        updatePopupNav();
      }

      function navigatePopupImage(delta, e) {
        if (e) e.stopPropagation();
        const p = selectedProduct;
        const imgs = Array.isArray(p.imageUrl) ? p.imageUrl : (p.imageUrl ? [p.imageUrl] : []);
        currentPopupImgIdx = (currentPopupImgIdx + delta + imgs.length) % imgs.length;
        document.getElementById("imgPopupContent").src = imgs[currentPopupImgIdx];
      }

      function updatePopupNav() {
        const p = selectedProduct;
        const imgs = Array.isArray(p.imageUrl) ? p.imageUrl : (p.imageUrl ? [p.imageUrl] : []);
        const show = imgs.length > 1;
        document.getElementById("popupPrev").style.display = show ? "flex" : "none";
        document.getElementById("popupNext").style.display = show ? "flex" : "none";
      }

      function closeImagePopup() {
        document.getElementById("imgPopupOverlay").classList.remove("open");
        document.body.style.overflow = "";
      }

      function selectFlavor(el, f) {
        selectedFlavor = f;
        document
          .querySelectorAll("#flavorPills .variant-pill")
          .forEach((p) => p.classList.remove("active"));
        el.classList.add("active");
        const _selFo = _productFlavorObjs.find(fo => fo.name === f);
        document.getElementById("productFlavor").textContent = _selFo ? shadeName(_selFo) : f;
        selectedQty = 1;
        document.getElementById("qtyValue").textContent = 1;
        // Clamp quantity to new flavor stock
        const stock = getCurrentStock();
        const max = Math.min(5, stock);
        let adjusted = false;
        if (selectedQty > max) {
          selectedQty = Math.max(1, max);
          adjusted = true;
        }
        const valEl = document.getElementById("qtyValue");
        valEl.textContent = selectedQty;
        if (adjusted) {
          valEl.classList.remove("qty-adjusted");
          void valEl.offsetWidth; // trigger reflow
          valEl.classList.add("qty-adjusted");
        }

        // Update bulk notice based on the new selectedQty
        const notice = document.getElementById("bulkNotice");
        if (notice) notice.style.display = "none";

        updateSummary();
      }

      function changeQty(delta) {
        const maxQty = Math.min(5, getCurrentStock() || 5);
        selectedQty = Math.min(maxQty, Math.max(1, selectedQty + delta));
        document.getElementById("qtyValue").textContent = selectedQty;

        // Show/hide bulk notice when qty reaches 3
        const notice = document.getElementById("bulkNotice");
        if (notice) notice.style.display = selectedQty >= 5 ? "flex" : "none";

        updateSummary();
      }

      /* ── DELIVERY ── */
      function selectDelivery(type) {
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
        updateSummary();
      }

      /* ── ORDER SUMMARY — FIX: guard against no product, read variants via parseField ── */
      function updateSummary() {
        const p = selectedProduct;
        if (!p) return;

        const variants = parseField(p.variants);
        const v = variants[selectedVariantIndex];
        const variantPrice = getProductPrice(p, selectedVariantIndex);

        // Build readable label
        let variantLabel = "";
        if (v) {
          if (typeof v === "object") {
            variantLabel = v.weight ? ` (${v.weight}${v.unit || ""})` : "";
          }
        }

        let name = prodName(p) + variantLabel;
        if (selectedFlavor) {
          const fo = _productFlavorObjs.find(f => f.name === selectedFlavor);
          name += ` — ${fo ? shadeName(fo) : selectedFlavor}`;
        }

        document.getElementById("summaryProduct").textContent = name;
        document.getElementById("summaryPrice").textContent =
          `${variantPrice.toLocaleString("fr-DZ")} DA × ${selectedQty}`;

        const subtotal = variantPrice * selectedQty;
        const deliveryCosts = getDeliveryCost();
        const rawCost = deliveryCosts[selectedDelivery];
        const freeShip = isFreeDelivery(subtotal);
        const cost = freeShip ? 0 : rawCost;
        const deliveryEl = document.getElementById("summaryDelivery");
        if (deliveryEl) {
          if (!selectedWilayaCode) {
            deliveryEl.textContent = "Select wilaya";
          } else if (freeShip) {
            deliveryEl.innerHTML = `<span style="color:#22a06b;font-weight:600">FREE</span>`;
          } else {
            deliveryEl.textContent = `+${cost.toLocaleString("fr-DZ")} DA (${selectedDelivery === "home" ? "Home" : "Office"})`;
          }
        }

        const deliveryCharge = selectedWilayaCode ? cost : 0;
        const total = subtotal + deliveryCharge;

        document.getElementById("summaryTotal").textContent =
          total.toLocaleString("fr-DZ") + " " + " DA";
      }

      /* ══════════════════════════════════════════════════════
         ALGERIA WILAYA / COMMUNE DATA
      ══════════════════════════════════════════════════════ */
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
      let selectedWilayaCode = "";
      let selectedCommuneName = "";
      let selectedCodeStopdesk = "";
      const dropdownState = { wilaya: false, commune: false };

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
        updateSummary();
      }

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

        if (w && !w.domicile && selectedDelivery === "home") selectDelivery("office");
        else if (w && !w.stopdesk && selectedDelivery === "office") selectDelivery("home");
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
        if (fieldLabelEl) fieldLabelEl.textContent = isOffice ? "Stopdesk" : "Commune";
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
        const homePriceEl = document.querySelector("#deliveryHome .delivery-option-price");
        const officePriceEl = document.querySelector("#deliveryOffice .delivery-option-price");
        const variants = parseField(selectedProduct ? selectedProduct.variants : []);
        const variantPrice = getProductPrice(selectedProduct, selectedVariantIndex);
        const subtotal = variantPrice * selectedQty;
        const free = selectedWilayaCode && isFreeDelivery(subtotal);
        if (homePriceEl)
          homePriceEl.innerHTML = !selectedWilayaCode ? "—"
            : free ? `<span style="color:#22a06b;font-weight:600">FREE</span>`
            : `+${costs.home.toLocaleString("fr-DZ")} DA`;
        if (officePriceEl)
          officePriceEl.innerHTML = !selectedWilayaCode ? "—"
            : free ? `<span style="color:#22a06b;font-weight:600">FREE</span>`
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

      function submitOrder() {
        if (!selectedProduct || getCurrentStock() <= 0) return;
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
        if (
          phoneEl.value &&
          !/^(05|06|07)[0-9]{8}$/.test(phoneEl.value.trim().replace(/\s/g, ""))
        ) {
          phoneEl.classList.add("error");
          document.getElementById("phoneErr").textContent =
            "Enter a valid Algerian phone number (05x, 06x or 07x)";
          valid = false;
        }

        if (!valid) {
          showToast("Please fill all required fields");
          return;
        }

        const p = selectedProduct;
        const variantPrice = getProductPrice(p, selectedVariantIndex);
        const subtotal = variantPrice * selectedQty;
        const rawCost = getDeliveryCost()[selectedDelivery];
        const deliveryCharge = isFreeDelivery(subtotal) ? 0 : rawCost;
        const cost = deliveryCharge;
        const totalNum = subtotal + deliveryCharge;
        const total = totalNum.toLocaleString("fr-DZ");
        const firstName = document.getElementById("firstName").value.trim();
        const lastName = document.getElementById("lastName").value.trim();
        const phone = document.getElementById("phone").value.trim();
        const address = document.getElementById("address").value.trim();
        const wilayaData = WILAYAS[selectedWilayaCode];
        const wilayaName = wilayaData ? wilayaData.name : selectedWilayaCode;
        const variants = parseField(p.variants);
        const v = variants[selectedVariantIndex];
        const variantStr = v
          ? v.weight
            ? `${v.weight}${v.unit || ""}`
            : v.label || v.name || ""
          : "";

        fetch(SUPABASE_URL + "/functions/v1/submit-order", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + SUPABASE_ANON_KEY },
          body: JSON.stringify({
            action: "submitProductOrder",
            firstName,
            lastName,
            phone,
            address,
            wilaya: selectedWilayaCode
              ? `${selectedWilayaCode} - ${wilayaName}`
              : "",
            idWilaya: parseInt(selectedWilayaCode, 10),
            commune: selectedDelivery === "office" ? "" : selectedCommuneName,
            codeStopdesk: selectedDelivery === "office" ? selectedCodeStopdesk : "",
            deliveryType: selectedDelivery,
            deliveryCost: deliveryCharge,
            items: [
              {
                productId: p.id,
                name: p.name,
                flavor: selectedFlavor || "",
                variant: variantStr,
                qty: selectedQty,
                unitPrice: variantPrice,
                lineTotal: variantPrice * selectedQty,
              },
            ],
            subtotal,
            total: totalNum,
          }),
        }).catch(() => {});

        const displayName = prodName(p);
        document.getElementById("successMsg").textContent =
          currentLang === "ar"
            ? `شكراً ${firstName}! طلبك لـ ${displayName} × ${selectedQty} — المجموع: ${total} د.ج. سنتصل بك قريباً للتأكيد.`
            : currentLang === "fr"
            ? `Merci ${firstName} ! Votre commande de ${displayName} × ${selectedQty} — Total : ${total} DA. Nous vous appellerons bientôt pour confirmer.`
            : `Thank you ${firstName}! Your order for ${displayName} × ${selectedQty} — Total: ${total} DA. We'll call you shortly to confirm.`;
        document.getElementById("successOverlay").classList.add("show");
      }

      function closeSuccess() {
        document.getElementById("successOverlay").classList.remove("show");
        window.location.href = "/products";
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
          "detail.weight": "SIZE",
          "detail.flavor": "Color",
          "detail.quantity": "Quantity",
          "detail.about": "About this product",
          "modal.shade": "Color",
          "modal.size": "Size",
          "form.firstName": "First Name",
          "form.lastName": "Last Name",
          "form.phone": "Phone Number",
          "form.wilaya": "Wilaya",
          "form.commune": "Commune",
          "form.deliveryType": "Delivery Type",
          "form.address": "Address (Optional)",
          "form.homeDelivery": "Home Delivery",
          "form.officePick": "Office Pickup",
          "form.deliveredDoor": "Delivered to your door",
          "form.pickupOffice": "Pickup at nearest office",
          "form.selectWilaya": "Select wilaya…",
          "form.selectWilayaFirst": "Select wilaya first",
          "form.orderNow": "Order Now",
          "form.buyNow": "Buy Now",
          "form.orderSummary": "Order Summary",
          "form.product": "Product",
          "form.price": "Price",
          "form.delivery": "Delivery",
          "form.total": "Total",
          "form.addToCart": "ADD TO CART",
          "form.confirmOrder": "CONFIRM ORDER",
          "section.alsoLike": "You May Also Like",
          "trust.secure": "Secure Order",
          "trust.authenticShort": "Quality Checked",
          "trust.call": "Call to Confirm",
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
          "footer.rights": "All rights reserved.",
          "search.cancel": "Cancel",
          "breadcrumb.home": "Home",
          "breadcrumb.products": "Products",
          "success.title": "Order Placed!",
          "success.follow": "Follow us on social media",
          "detail.bulkLabel": "Wholesale Pricing",
          "detail.bulkNotice": "Ordering 5 or more? Contact us for a special wholesale discount!",
          "success.back": "Back to Products",
        },
        fr: {
          "nav.home": "Accueil",
          "nav.products": "Produits",
          "nav.contact": "Contact",
          "search.placeholder": "Rechercher barres, disques, équipement…",
          "detail.weight": "Taille",
          "detail.flavor": "Couleur",
          "detail.quantity": "Quantité",
          "detail.about": "À propos du produit",
          "modal.shade": "Couleur",
          "modal.size": "Taille",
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
          "form.orderNow": "Commander Maintenant",
          "form.buyNow": "Acheter Maintenant",
          "form.orderSummary": "Récapitulatif",
          "form.product": "Produit",
          "form.price": "Prix",
          "form.delivery": "Livraison",
          "form.total": "Total",
          "form.addToCart": "AJOUTER AU PANIER",
          "form.confirmOrder": "CONFIRMER LA COMMANDE",
          "section.alsoLike": "Vous Aimerez Aussi",
          "trust.secure": "Commande Sécurisée",
          "trust.authenticShort": "Contrôle Qualité",
          "trust.call": "Confirmé par Téléphone",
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
          "breadcrumb.home": "Accueil",
          "breadcrumb.products": "Produits",
          "detail.bulkLabel": "Prix de Gros",
          "detail.bulkNotice": "Vous en commandez 5 ou plus ? Contactez-nous pour une remise spéciale !",
          "success.title": "Commande Passée !",
          "success.follow": "Suivez-nous sur les réseaux sociaux",
          "success.back": "Retour aux Produits",
        },
        ar: {
          "nav.home": "الرئيسية",
          "nav.products": "المنتجات",
          "nav.contact": "اتصل بنا",
          "search.placeholder": "ابحث عن بارات وأقراص ومعدات…",
          "detail.weight": "المقاس",
          "detail.flavor": "اللون",
          "detail.quantity": "الكمية",
          "detail.about": "عن هذا المنتج",
          "modal.shade": "اللون",
          "modal.size": "المقاس",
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
          "form.orderNow": "اطلب الآن",
          "form.buyNow": "اشترِ الآن",
          "form.orderSummary": "ملخص الطلب",
          "form.product": "المنتج",
          "form.price": "السعر",
          "form.delivery": "التوصيل",
          "form.total": "الإجمالي",
          "form.addToCart": "أضف إلى السلة",
          "form.confirmOrder": "تأكيد الطلب",
          "section.alsoLike": "قد يعجبك أيضًا",
          "trust.secure": "طلب آمن",
          "trust.authenticShort": "جودة مفحوصة",
          "trust.call": "تأكيد عبر الهاتف",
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
          "breadcrumb.home": "الرئيسية",
          "breadcrumb.products": "المنتجات",
          "detail.bulkLabel": "أسعار الجملة",
          "detail.bulkNotice": "تطلب 5 قطع أو أكثر؟ تواصل معنا للحصول على خصم خاص للجملة!",
          "success.title": "تم تأكيد الطلب!",
          "success.follow": "تابعنا على مواقع التواصل الاجتماعي",
          "success.back": "العودة إلى المنتجات",
        },
      };

      let currentLang = "fr";
      function catName(item) {
        if (!item) return "";
        const key = "name" + currentLang.charAt(0).toUpperCase() + currentLang.slice(1);
        return item[key] || item.nameEn || item.name || "";
      }
      function prodName(p) {
        if (!p) return "";
        const key = "name" + currentLang.charAt(0).toUpperCase() + currentLang.slice(1);
        return p[key] || p.nameEn || p.name || "";
      }
      function prodBrand(p) {
        if (!p) return "";
        const key = "brand" + currentLang.charAt(0).toUpperCase() + currentLang.slice(1);
        return p[key] || p.brandEn || p.brand || "";
      }
      function prodDesc(p) {
        if (!p) return "";
        const key = "description" + currentLang.charAt(0).toUpperCase() + currentLang.slice(1);
        return p[key] || p.descriptionEn || p.description || "";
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
      function refreshProductLang() {
        const p = selectedProduct;
        if (!p) return;
        document.title = `${prodName(p)} – TaurusFit`;
        const bnEl = document.getElementById("breadcrumbName");
        if (bnEl) bnEl.textContent = prodName(p);
        const brandEl = document.getElementById("productBrand");
        if (brandEl) brandEl.textContent = prodBrand(p);
        const nameEl = document.getElementById("productName");
        if (nameEl) nameEl.textContent = prodName(p);
        const descEl = document.getElementById("productDescription");
        if (descEl) descEl.innerHTML = prodDesc(p) || `${prodName(p)} by ${prodBrand(p)} — a TaurusFit performance gear product.`;
        // Category tags
        const catEl = document.getElementById("productCategories");
        if (catEl) {
          const tags = [];
          parseField(p.categoryIds).forEach(cid => { const c = _allCategories.find(x => x.id === cid); if (c) tags.push(`<span class="cat-tag primary">${catName(c)}</span>`); });
          parseField(p.subCategoryIds).forEach(sid => { const s = _allSubCategories.find(x => x.id === sid); if (s) tags.push(`<span class="cat-tag">${catName(s)}</span>`); });
          catEl.innerHTML = tags.join("");
        }
        // Variant pill labels (update text only, preserve classes)
        const weightPills = document.getElementById("weightPills");
        if (weightPills) {
          const variants = parseField(p.variants);
          weightPills.querySelectorAll(".variant-pill").forEach((pill, i) => {
            const v = variants[i];
            if (v !== undefined) pill.textContent = varLabel(v, i);
          });
        }
        // Flavor/shade pill labels
        const flavorPills = document.getElementById("flavorPills");
        if (flavorPills) {
          flavorPills.querySelectorAll(".variant-pill").forEach((pill, i) => {
            const fo = _productFlavorObjs[i];
            if (fo) pill.textContent = shadeName(fo);
          });
        }
        // Current flavor label
        const flavorEl = document.getElementById("productFlavor");
        if (flavorEl && selectedFlavor) {
          const fo = _productFlavorObjs.find(f => f.name === selectedFlavor);
          if (fo) flavorEl.textContent = shadeName(fo);
        }
        updatePriceDisplay();
        updateSummary();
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
        renderCatNav(_allCategories, _allSubCategories, _allSubSubCategories);
        sanitizeFooterAndModals(lang);
        refreshProductLang();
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
         UI HELPERS
      ══════════════════════════════════════════════════════ */
      /* ══ CART — localStorage persistence ══ */
      const CART_KEY = "bybens_cart";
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
      function _itemMaxQty(item) {
        const pid = item.productId || item.id;
        const product = _allProducts.find(
          (p) => p.id === pid || p.productId === pid,
        );
        if (!product) return 5;
        const variants = parseField(product.variants);
        const variantLabels = variants.map((v) =>
          typeof v === "object"
            ? v.weight
              ? `${v.weight}${v.unit || ""}`
              : v.label || v.name || ""
            : String(v),
        );
        const vIdx = Math.max(0, variantLabels.indexOf(item.variant));
        const v = variants[vIdx];
        if (v && typeof v === "object" && v.flavorStock && item.flavor) {
          const s = Number(v.flavorStock[item.flavor]);
          return Math.min(5, isNaN(s) ? 5 : Math.max(1, s));
        }
        const flavorObjs = parseField(product.flavors).map((f) =>
          typeof f === "object"
            ? { name: f.name || "", qty: f.qty || 0 }
            : { name: String(f), qty: 0 },
        );
        if (flavorObjs.some((fo) => fo.qty > 0) && item.flavor) {
          const fo = flavorObjs.find((f) => f.name === item.flavor);
          if (fo) return Math.min(5, Math.max(1, fo.qty));
        }
        const stock = Number(product.stock);
        return Math.min(5, isNaN(stock) || stock <= 0 ? 5 : Math.max(1, stock));
      }

      function cartQty(idx, d) {
        const items = cartGet();
        if (!items[idx]) return;
        items[idx].qty = Math.min(
          _itemMaxQty(items[idx]),
          Math.max(1, items[idx].qty + d),
        );
        cartSave(items);
        cartUpdateBadge();
        _renderCartDrawer();
      }
      function cartRemove(idx) {
        const items = cartGet();
        items.splice(idx, 1);
        cartSave(items);
        cartUpdateBadge();
        _renderCartDrawer();
      }
      function cartCheckout() {
        window.location.href = "/checkout";
      }
      function addToCartFromDetail() {
        if (!selectedProduct) return;
        const p = selectedProduct;
        if (getCurrentStock() <= 0) return;
        const variants = parseField(p.variants);
        const v = variants[selectedVariantIndex];
        const unitPrice = getProductPrice(p, selectedVariantIndex);
        let variantLabel = "";
        if (v && typeof v === "object")
          variantLabel = v.weight ? `${v.weight}${v.unit || ""}` : "";
        const items = cartGet();
        const key = `${p.id}__${selectedVariantIndex}__${selectedFlavor}`;
        const existing = items.find((i) => i.key === key);
        if (existing) {
          existing.qty = Math.min(
            _itemMaxQty(existing),
            existing.qty + selectedQty,
          );
        } else {
          items.push({
            key,
            id: p.id,
            name: p.name,
            variant: variantLabel,
            flavor: selectedFlavor || "",
            unitPrice,
            qty: selectedQty,
            freeDelivery: p.freeDelivery || false,
            imageUrl:
              (Array.isArray(p.imageUrl) ? p.imageUrl[0] : p.imageUrl) || "",
          });
        }
        cartSave(items);
        cartUpdateBadge();
        if (window.TaurusPixel) { window.TaurusPixel.trackAddToCart(p, selectedQty); }
        // Open cart drawer to confirm
        if (!_cartOpen) toggleCart();
        else _renderCartDrawer();
      }

      /* ── ADD-TO-CART MODAL (also-like) ── */
      let _atcProduct = null,
        _atcQty = 1,
        _atcFlavor = "",
        _atcFlavorObjs = [],
        _atcVariantIdx = 0;
      function openAddToCartModal(productId) {
        const p = _allProducts.find((x) => x.id === productId);
        if (!p) return;
        _atcProduct = p;
        _atcQty = 1;
        _atcFlavor = "";
        _atcVariantIdx = 0;
        const _atcImg0 = Array.isArray(p.imageUrl) ? p.imageUrl[0] : p.imageUrl;
        document.getElementById("atcImg").innerHTML = _atcImg0
          ? `<img src="${_atcImg0}" alt="${p.name}">`
          : `<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/></svg>`;
        document.getElementById("atcName").textContent = p.name;
        _atcRefreshPrice();
        _atcFlavorObjs = parseField(p.flavors)
          .map((f) =>
            typeof f === "object"
              ? { name: f.name || f.label || "", qty: f.qty || 0 }
              : { name: String(f), qty: 0 },
          )
          .filter((fo) => fo.name);
        document.getElementById("atcFlavorSection").style.display =
          _atcFlavorObjs.length ? "" : "none";
        _atcRenderFlavorOptions();
        const variants = parseField(p.variants);
        const weightSec = document.getElementById("atcWeightSection");
        if (variants.length) {
          document.getElementById("atcWeightOptions").innerHTML = variants
            .map((v, i) => {
              const lbl =
                typeof v === "object"
                  ? v.weight
                    ? `${v.weight}${v.unit || ""}`
                    : v.label || v.name || `Option ${i + 1}`
                  : String(v);
              return `<button class="atc-option${i === 0 ? " active" : ""}" onclick="atcPickVariant(this,${i})">${lbl}</button>`;
            })
            .join("");
          weightSec.style.display = "";
        } else {
          weightSec.style.display = "none";
        }
        document.getElementById("atcQtyVal").textContent = 1;
        document.getElementById("atcOverlay").classList.add("open");
        document.body.style.overflow = "hidden";
      }
      function _atcRenderFlavorOptions() {
        const p = _atcProduct;
        if (!p || !_atcFlavorObjs.length) return;
        const variants = parseField(p.variants);
        const v = variants[_atcVariantIdx];
        const hasFlavorStock =
          v && typeof v === "object" && v.flavorStock !== undefined;
        const hasOldQty =
          !hasFlavorStock && _atcFlavorObjs.some((fo) => fo.qty > 0);
        const isOOS = (fo) => {
          if (hasFlavorStock)
            return (
              v.flavorStock[fo.name] !== undefined &&
              v.flavorStock[fo.name] <= 0
            );
          if (hasOldQty) return fo.qty <= 0;
          return false;
        };
        const firstAvail =
          _atcFlavorObjs.find((fo) => !isOOS(fo)) || _atcFlavorObjs[0];
        if (!_atcFlavor || isOOS({ name: _atcFlavor }))
          _atcFlavor = firstAvail.name;
        document.getElementById("atcFlavorOptions").innerHTML = _atcFlavorObjs
          .map((fo) => {
            const oos = isOOS(fo);
            const active = fo.name === _atcFlavor;
            return `<button class="atc-option${active ? " active" : ""}" ${oos ? 'disabled style="opacity:.4;cursor:not-allowed;text-decoration:line-through;"' : `onclick="atcPickFlavor(this,'${fo.name.replace(/'/g, "\\'")}')"`}>${fo.name}${oos ? " (OOS)" : ""}</button>`;
          })
          .join("");
      }
      function _atcRefreshPrice() {
        const p = _atcProduct;
        if (!p) return;
        const v = parseField(p.variants)[_atcVariantIdx];
        const base = v && typeof v === "object" ? v.price || 0 : 0;
        const disc = p.discount || 0;
        const final = disc > 0 ? Math.round(base * (1 - disc / 100)) : base;
        document.getElementById("atcPrice").textContent =
          final > 0 ? `${final.toLocaleString()} DA` : "";
      }
      function atcPickFlavor(btn, f) {
        document
          .querySelectorAll("#atcFlavorOptions .atc-option")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        _atcFlavor = f;
        _atcQty = 1;
        document.getElementById("atcQtyVal").textContent = 1;
      }
      function atcPickVariant(btn, idx) {
        document
          .querySelectorAll("#atcWeightOptions .atc-option")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        _atcVariantIdx = idx;
        _atcRefreshPrice();
        _atcRenderFlavorOptions();
      }
      function _atcCurrentFlavorQty() {
        const p = _atcProduct;
        if (!p) return 5;
        const variants = parseField(p.variants);
        const v = variants[_atcVariantIdx];
        if (v && typeof v === "object" && v.flavorStock && _atcFlavor)
          return Number(v.flavorStock[_atcFlavor]) || 0;
        if (!_atcFlavorObjs.length || !_atcFlavorObjs.some((fo) => fo.qty > 0))
          return Number(p.stock) || 5;
        const fo = _atcFlavorObjs.find((f) => f.name === _atcFlavor);
        return fo ? fo.qty : 1;
      }
      function atcChangeQty(d) {
        const maxQty = Math.min(5, _atcCurrentFlavorQty());
        _atcQty = Math.min(maxQty, Math.max(1, _atcQty + d));
        document.getElementById("atcQtyVal").textContent = _atcQty;
      }
      function closeAddToCartModal() {
        document.getElementById("atcOverlay").classList.remove("open");
        document.body.style.overflow = "";
      }
      function confirmAddToCart() {
        const p = _atcProduct;
        if (!p) return;
        const variants = parseField(p.variants);
        const v = variants[_atcVariantIdx];
        const base = v && typeof v === "object" ? v.price || 0 : 0;
        const disc = p.discount || 0;
        const unitPrice = disc > 0 ? Math.round(base * (1 - disc / 100)) : base;
        const variantLabel = v
          ? typeof v === "object"
            ? v.weight
              ? `${v.weight}${v.unit || ""}`
              : v.label || v.name || ""
            : String(v)
          : "";
        const items = cartGet();
        const existing = items.find(
          (i) =>
            i.productId === p.id &&
            i.flavor === _atcFlavor &&
            i.variant === variantLabel,
        );
        if (existing) {
          existing.qty = Math.min(
            _itemMaxQty(existing),
            existing.qty + _atcQty,
          );
        } else {
          items.push({
            productId: p.id,
            name: p.name,
            imageUrl:
              (Array.isArray(p.imageUrl) ? p.imageUrl[0] : p.imageUrl) || "",
            unitPrice,
            qty: _atcQty,
            flavor: _atcFlavor,
            variant: variantLabel,
            freeDelivery: p.freeDelivery || false,
          });
        }
        cartSave(items);
        cartUpdateBadge();
        closeAddToCartModal();
        if (window.TaurusPixel) { window.TaurusPixel.trackAddToCart(p, _atcQty); }
        if (!_cartOpen) toggleCart();
        else _renderCartDrawer();
      }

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
            <div class="search-drop-item" onclick="closeSearchDropdown(); window.location.href='/product-detail?id=${encodeURIComponent(p.id)}'">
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

      function closeSearchDropdown() {
        const dropdown = document.getElementById("searchDropdown");
        if (dropdown) {
          dropdown.classList.remove("open");
          dropdown.innerHTML = "";
        }
        const input = document.getElementById("searchInput");
        if (input) input.value = "";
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
        } else {
          closeSearchDropdown();
        }
      }

      document.getElementById("navSearch")?.addEventListener("click", (e) => {
        if (e.target.id === "navSearch") toggleMobileSearch(false);
      });

      document
        .getElementById("searchInput")
        .addEventListener("keydown", (e) => {
          if (e.key === "Escape") closeSearchDropdown();
          if (e.key === "Enter") {
            const q = e.target.value.trim();
            if (q) {
              closeSearchDropdown();
              window.location.href = `/products?q=${encodeURIComponent(q)}`;
            }
          }
        });

      /* ── TOAST ── */
      let toastTimer;
      function showToast(msg) {
        const toast = document.getElementById("toast");
        document.getElementById("toastMsg").textContent = msg;
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
      }

      /* ── SCROLL ── */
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

      /* ── FLOATING BUY NOW ── */
      function scrollToOrderForm() {
        var target = document.querySelector('.order-form-title') || document.getElementById('firstName');
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        var firstInput = document.getElementById('firstName');
        if (firstInput) setTimeout(function () { firstInput.focus({ preventScroll: true }); }, 500);
      }
      window.scrollToOrderForm = scrollToOrderForm;

      (function () {
        var floatBtn = document.getElementById('buyNowFloat');
        var pricing = document.querySelector('.product-detail-pricing');
        var formTitle = document.querySelector('.order-form-title');
        if (!floatBtn || !pricing || !formTitle) return;
        var pastPricing = false;
        var reachedForm = false;
        var pricingObs = new IntersectionObserver(function (entries) {
          pastPricing = entries[0].boundingClientRect.top < 0;
          update();
        }, { threshold: 0 });
        var formObs = new IntersectionObserver(function (entries) {
          reachedForm = entries[0].isIntersecting;
          update();
        }, { threshold: 0, rootMargin: '0px 0px -60% 0px' });
        pricingObs.observe(pricing);
        formObs.observe(formTitle);
        function update() {
          floatBtn.classList.toggle('show', pastPricing && !reachedForm);
        }
      })();

      /* ══════════════════════════════════════════════════════
         INIT
      ══════════════════════════════════════════════════════ */
      document.addEventListener("DOMContentLoaded", () => {
        cartUpdateBadge();
        populateWilayas();
        loadProductData();
        
        // Auto-fill from user account
        const user = JSON.parse(localStorage.getItem('bybens_user'));
        if (user) {
          document.getElementById('firstName').value = user.firstName || '';
          document.getElementById('lastName').value = user.lastName || '';
          document.getElementById('phone').value = user.phone || '';
          document.getElementById('address').value = user.address || '';
        }

        const savedLang = localStorage.getItem("bybens_lang") || "fr";
        if (savedLang !== "fr") switchLang(savedLang);
      });
