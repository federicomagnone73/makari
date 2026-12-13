(() => {
  "use strict";

  const DEFAULT_DATA = {
    version: "20261213.102800",
    updatedAt: "2026-12-13T10:28:00Z",
    defaultLang: "it",
    i18n: {
      it: {
        appTitle: "krabbler",
        navGenerator: "Generatore",
        navVault: "Coppie Salvate",
        navIo: "JSON & Backup",
        installPwa: "Installa PWA",
        secGenTitle: "Genera Coppia Crittografica",
        secGenDesc: "Generazione locale tramite Web Crypto API. Nessuna chiave lascia il dispositivo.",
        lblKeyName: "Etichetta / Nome Chiave",
        lblKeyAlgo: "Algoritmo",
        btnGenerate: "Genera Coppia",
        lblPubPreview: "Chiave Pubblica (SPKI / PEM)",
        lblPrivPreview: "Chiave Privata (PKCS#8 / PEM)",
        secVaultTitle: "Coppie Crittografiche nel File",
        secVaultDesc: "Gestisci le coppie caricate o appena generate prima di salvare il file JSON.",
        emptyVaultMsg: "Nessuna coppia presente. Generane una o importa un JSON.",
        secIoTitle: "Gestione File JSON & Versioning",
        secIoDesc: "Ogni salvataggio aggiorna automaticamente la versione al formato YYYYMMDD.HHmmss.",
        lblImportJson: "Carica JSON",
        btnSaveJson: "Salva JSON",
        btnResetDefault: "Ripristina Template"
      },
      en: {
        appTitle: "krabbler",
        navGenerator: "Generator",
        navVault: "Saved Keypairs",
        navIo: "JSON & Backup",
        installPwa: "Install PWA",
        secGenTitle: "Generate Cryptographic Keypair",
        secGenDesc: "Local generation via Web Crypto API. No private key ever leaves your device.",
        lblKeyName: "Key Label / Name",
        lblKeyAlgo: "Algorithm",
        btnGenerate: "Generate Keypair",
        lblPubPreview: "Public Key (SPKI / PEM)",
        lblPrivPreview: "Private Key (PKCS#8 / PEM)",
        secVaultTitle: "Cryptographic Keypairs in File",
        secVaultDesc: "Manage loaded or newly generated keypairs before saving the JSON file.",
        emptyVaultMsg: "No keypairs found. Generate one or import a JSON file.",
        secIoTitle: "JSON File & Versioning",
        secIoDesc: "Every save automatically updates the version to YYYYMMDD.HHmmss.",
        lblImportJson: "Load JSON",
        btnSaveJson: "Save JSON",
        btnResetDefault: "Reset Template"
      }
    },
    sections: {
      generator: {
        defaultAlgorithm: "ECDSA-P256"
      },
      vault: {
        keypairs: []
      }
    }
  };

  let appState = structuredClone(DEFAULT_DATA);
  let currentLang = appState.defaultLang || "it";
  let deferredInstallPrompt = null;
  let activeFileHandle = null;
  let latestGeneratedItem = null;
  let bannerTimeoutId = null;

  const $ = (id) => document.getElementById(id);

  function formatTimestampVersion(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    const yyyy = date.getFullYear();
    const mm = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());
    const min = pad(date.getMinutes());
    const ss = pad(date.getSeconds());
    return `${yyyy}${mm}${dd}.${hh}${min}${ss}`;
  }

  function sanitizeFilenamePart(name) {
    return String(name || "key")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "key";
  }

  function showBanner(message, type = "info") {
    const banner = $("status-banner");
    if (!banner) return;
    if (bannerTimeoutId) {
      clearTimeout(bannerTimeoutId);
    }
    banner.textContent = message;
    banner.className = `status-banner ${type}`;
    bannerTimeoutId = setTimeout(() => {
      banner.classList.add("hidden");
    }, 5000);
  }

  function arrayBufferToPem(buffer, label) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = window.btoa(binary);
    const lines = base64.match(/.{1,64}/g) || [];
    return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----`;
  }

  async function computeFingerprint(spkiBuffer) {
    const hashBuffer = await window.crypto.subtle.digest("SHA-256", spkiBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray
      .slice(0, 12)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(":");
  }

  async function generateKeyPairPEM(algoChoice) {
    let algorithmParams;
    let usages;

    if (algoChoice === "ECDSA-P256") {
      algorithmParams = { name: "ECDSA", namedCurve: "P-256" };
      usages = ["sign", "verify"];
    } else if (algoChoice === "RSA-OAEP-4096") {
      algorithmParams = {
        name: "RSA-OAEP",
        modulusLength: 4096,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256"
      };
      usages = ["encrypt", "decrypt"];
    } else {
      algorithmParams = {
        name: "RSA-OAEP",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256"
      };
      usages = ["encrypt", "decrypt"];
    }

    const keyPair = await window.crypto.subtle.generateKey(algorithmParams, true, usages);
    const spkiBuffer = await window.crypto.subtle.exportKey("spki", keyPair.publicKey);
    const pkcs8Buffer = await window.crypto.subtle.exportKey("pkcs8", keyPair.privateKey);

    const publicKeyPem = arrayBufferToPem(spkiBuffer, "PUBLIC KEY");
    const privateKeyPem = arrayBufferToPem(pkcs8Buffer, "PRIVATE KEY");
    const fingerprint = await computeFingerprint(spkiBuffer);

    return { publicKeyPem, privateKeyPem, fingerprint };
  }

  async function savePemFile(pemContent, filename) {
    if (!pemContent) {
      showBanner("Nessun contenuto PEM disponibile.", "error");
      return;
    }

    const canUseFilePicker =
      typeof window.showSaveFilePicker === "function" && window.self === window.top;

    if (canUseFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [
            {
              description: "PEM Key File",
              accept: { "application/x-pem-file": [".pem"], "text/plain": [".pem"] }
            }
          ]
        });
        const writable = await handle.createWritable();
        await writable.write(pemContent);
        await writable.close();
        showBanner(`File PEM salvato: ${filename}`, "success");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") {
          showBanner("Salvataggio .pem annullato.", "info");
          return;
        }
      }
    }

    try {
      const blob = new Blob([pemContent], { type: "application/x-pem-file;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 250);
      showBanner(`File PEM scaricato: ${filename}`, "success");
    } catch (err) {
      showBanner(`Impossibile salvare il file PEM: ${err.message}`, "error");
    }
  }

  function applyTranslations() {
    const dict = (appState.i18n && appState.i18n[currentLang]) || DEFAULT_DATA.i18n.it;
    const fallback = DEFAULT_DATA.i18n.it;
    const t = (key) => dict[key] || fallback[key] || key;

    $("ui-app-title").textContent = t("appTitle");
    $("nav-generator").textContent = t("navGenerator");
    $("nav-vault").textContent = t("navVault");
    $("nav-io").textContent = t("navIo");
    $("install-pwa-btn").textContent = t("installPwa");

    $("sec-gen-title").textContent = t("secGenTitle");
    $("sec-gen-desc").textContent = t("secGenDesc");
    $("lbl-key-name").textContent = t("lblKeyName");
    $("lbl-key-algo").textContent = t("lblKeyAlgo");
    $("btn-generate").textContent = t("btnGenerate");
    $("lbl-pub-preview").textContent = t("lblPubPreview");
    $("lbl-priv-preview").textContent = t("lblPrivPreview");

    $("sec-vault-title").textContent = t("secVaultTitle");
    $("sec-vault-desc").textContent = t("secVaultDesc");
    $("empty-vault-msg").textContent = t("emptyVaultMsg");

    $("sec-io-title").textContent = t("secIoTitle");
    $("sec-io-desc").textContent = t("secIoDesc");
    $("lbl-import-json").textContent = t("lblImportJson");
    $("btn-save-json").textContent = t("btnSaveJson");
    $("btn-reset-default").textContent = t("btnResetDefault");
  }

  function renderVault() {
    const keypairs = appState.sections?.vault?.keypairs || [];
    $("keys-count").textContent = String(keypairs.length);
    const listEl = $("keys-list");

    if (keypairs.length === 0) {
      listEl.innerHTML = "";
      const emptyP = document.createElement("p");
      emptyP.className = "empty-state";
      emptyP.id = "empty-vault-msg";
      const dict = (appState.i18n && appState.i18n[currentLang]) || DEFAULT_DATA.i18n.it;
      emptyP.textContent = dict.emptyVaultMsg || DEFAULT_DATA.i18n.it.emptyVaultMsg;
      listEl.appendChild(emptyP);
      return;
    }

    listEl.innerHTML = "";
    keypairs.forEach((item, index) => {
      const safeBase = sanitizeFilenamePart(item.label);
      const card = document.createElement("div");
      card.className = "key-item";

      const top = document.createElement("div");
      top.className = "key-item-top";

      const info = document.createElement("div");
      info.innerHTML = `<strong>${escapeHtml(item.label)}</strong> <span class="key-meta">(${escapeHtml(item.algorithm)} · SHA-256: ${escapeHtml(item.fingerprint)})</span><div class="key-meta">Creata: ${escapeHtml(item.createdAt)}</div>`;

      const actions = document.createElement("div");
      actions.className = "actions-row";

      const pubPemBtn = document.createElement("button");
      pubPemBtn.type = "button";
      pubPemBtn.className = "btn btn-small btn-secondary";
      pubPemBtn.textContent = "Pub .pem";
      pubPemBtn.addEventListener("click", () => savePemFile(item.publicKeyPem, `${safeBase}-public.pem`));

      const privPemBtn = document.createElement("button");
      privPemBtn.type = "button";
      privPemBtn.className = "btn btn-small btn-secondary";
      privPemBtn.textContent = "Priv .pem";
      privPemBtn.addEventListener("click", () => savePemFile(item.privateKeyPem, `${safeBase}-private.pem`));

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn btn-small";
      toggleBtn.textContent = "Mostra/Nascondi";

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-small btn-danger";
      delBtn.textContent = "Elimina";

      actions.append(pubPemBtn, privPemBtn, toggleBtn, delBtn);
      top.append(info, actions);

      const details = document.createElement("div");
      details.className = "key-item-details hidden";
      details.innerHTML = `
        <div class="key-block">
          <div class="key-header"><span>Chiave Pubblica</span></div>
          <textarea readonly rows="5">${escapeHtml(item.publicKeyPem)}</textarea>
        </div>
        <div class="key-block">
          <div class="key-header"><span>Chiave Privata</span></div>
          <textarea readonly rows="5">${escapeHtml(item.privateKeyPem)}</textarea>
        </div>
      `;

      toggleBtn.addEventListener("click", () => {
        details.classList.toggle("hidden");
      });

      delBtn.addEventListener("click", () => {
        appState.sections.vault.keypairs.splice(index, 1);
        renderVault();
        showBanner("Coppia rimossa dalla memoria locale.", "info");
      });

      card.append(top, details);
      listEl.appendChild(card);
    });
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function renderAll() {
    $("ui-version-badge").textContent = `v${appState.version || formatTimestampVersion()}`;
    $("lang-selector").value = currentLang;
    if (appState.sections?.generator?.defaultAlgorithm) {
      $("key-algo").value = appState.sections.generator.defaultAlgorithm;
    }
    applyTranslations();
    renderVault();
  }

  function normalizeImportedJson(parsed) {
    const base = structuredClone(DEFAULT_DATA);
    const safeObj = parsed && typeof parsed === "object" ? parsed : {};
    return {
      version: typeof safeObj.version === "string" ? safeObj.version : formatTimestampVersion(),
      updatedAt: typeof safeObj.updatedAt === "string" ? safeObj.updatedAt : new Date().toISOString(),
      defaultLang: safeObj.defaultLang === "en" ? "en" : "it",
      i18n: {
        it: { ...base.i18n.it, ...(safeObj.i18n?.it || {}) },
        en: { ...base.i18n.en, ...(safeObj.i18n?.en || {}) }
      },
      sections: {
        generator: {
          ...base.sections.generator,
          ...(safeObj.sections?.generator || {})
        },
        vault: {
          keypairs: Array.isArray(safeObj.sections?.vault?.keypairs)
            ? safeObj.sections.vault.keypairs
            : []
        }
      }
    };
  }

  async function writeWithFilePicker(jsonString, suggestedName) {
    let handle = activeFileHandle;

    if (handle) {
      try {
        const writable = await handle.createWritable();
        await writable.write(jsonString);
        await writable.close();
        return true;
      } catch (err) {
        if (err && err.name === "AbortError") {
          return false;
        }
        activeFileHandle = null;
        handle = null;
      }
    }

    if (!handle) {
      handle = await window.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description: "JSON File",
            accept: { "application/json": [".json"] }
          }
        ]
      });
      const writable = await handle.createWritable();
      await writable.write(jsonString);
      await writable.close();
      activeFileHandle = handle;
      return true;
    }

    return false;
  }

  function downloadJsonBlob(jsonString, filename) {
    const blob = new Blob([jsonString], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 250);
  }

  async function handleSaveJson() {
    try {
      const now = new Date();
      const nextVersion = formatTimestampVersion(now);

      appState = normalizeImportedJson(appState);
      appState.version = nextVersion;
      appState.updatedAt = now.toISOString();
      appState.defaultLang = currentLang;
      appState.sections.generator.defaultAlgorithm = $("key-algo").value || "ECDSA-P256";

      renderAll();

      const jsonString = JSON.stringify(appState, null, 2);
      const suggestedName = `krabbler-${nextVersion}.json`;

      const canUseFilePicker =
        typeof window.showSaveFilePicker === "function" && window.self === window.top;

      if (canUseFilePicker) {
        try {
          const saved = await writeWithFilePicker(jsonString, suggestedName);
          if (saved) {
            showBanner(`File salvato con versione ${nextVersion}`, "success");
            return;
          }
          showBanner("Salvataggio JSON annullato.", "info");
          return;
        } catch (pickerErr) {
          if (pickerErr && pickerErr.name === "AbortError") {
            showBanner("Salvataggio JSON annullato.", "info");
            return;
          }
          downloadJsonBlob(jsonString, suggestedName);
          showBanner(`JSON scaricato tramite download (${suggestedName})`, "success");
          return;
        }
      }

      downloadJsonBlob(jsonString, suggestedName);
      showBanner(`JSON scaricato (${suggestedName})`, "success");
    } catch (err) {
      showBanner(`Errore durante il salvataggio del JSON: ${err.message}`, "error");
    }
  }

  async function init() {
    try {
      const res = await fetch("krabbler-default.json", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        appState = normalizeImportedJson(json);
        currentLang = appState.defaultLang;
      }
    } catch (_) {
      // Fallback su DEFAULT_DATA
    }

    renderAll();

    $("btn-generate").addEventListener("click", async () => {
      const labelInput = $("key-label").value.trim();
      const algo = $("key-algo").value;
      const label = labelInput || `key-${Date.now()}`;

      try {
        $("btn-generate").disabled = true;
        const { publicKeyPem, privateKeyPem, fingerprint } = await generateKeyPairPEM(algo);

        const newItem = {
          id: crypto.randomUUID(),
          label,
          algorithm: algo,
          fingerprint,
          createdAt: new Date().toISOString(),
          publicKeyPem,
          privateKeyPem
        };

        latestGeneratedItem = newItem;
        $("preview-pub").value = publicKeyPem;
        $("preview-priv").value = privateKeyPem;
        $("latest-preview").classList.remove("hidden");

        appState.sections.vault.keypairs.unshift(newItem);
        $("key-label").value = "";
        renderVault();
        showBanner(`Coppia "${label}" generata localmente.`, "success");
      } catch (err) {
        showBanner(`Errore generazione chiave: ${err.message}`, "error");
      } finally {
        $("btn-generate").disabled = false;
      }
    });

    $("btn-save-preview-pub").addEventListener("click", () => {
      const base = sanitizeFilenamePart(latestGeneratedItem?.label || "keypair");
      savePemFile($("preview-pub").value, `${base}-public.pem`);
    });

    $("btn-save-preview-priv").addEventListener("click", () => {
      const base = sanitizeFilenamePart(latestGeneratedItem?.label || "keypair");
      savePemFile($("preview-priv").value, `${base}-private.pem`);
    });

    document.querySelectorAll("[data-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const targetId = btn.getAttribute("data-copy");
        const textarea = $(targetId);
        if (!textarea || !textarea.value) return;
        await navigator.clipboard.writeText(textarea.value);
        showBanner("Chiave copiata negli appunti.", "info");
      });
    });

    $("json-file-input").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        appState = normalizeImportedJson(parsed);
        currentLang = appState.defaultLang;
        activeFileHandle = null;
        renderAll();
        showBanner(`Importato "${file.name}" (v${appState.version})`, "success");
      } catch (err) {
        showBanner(`JSON non valido: ${err.message}`, "error");
      } finally {
        e.target.value = "";
      }
    });

    $("btn-save-json").addEventListener("click", handleSaveJson);

    $("btn-reset-default").addEventListener("click", () => {
      appState = structuredClone(DEFAULT_DATA);
      appState.version = formatTimestampVersion();
      activeFileHandle = null;
      latestGeneratedItem = null;
      $("latest-preview").classList.add("hidden");
      renderAll();
      showBanner("Template iniziale ripristinato.", "info");
    });

    $("lang-selector").addEventListener("change", (e) => {
      currentLang = e.target.value;
      appState.defaultLang = currentLang;
      applyTranslations();
      renderVault();
    });

    $("hamburger-btn").addEventListener("click", () => {
      const menu = $("nav-menu");
      const expanded = menu.classList.toggle("open");
      $("hamburger-btn").setAttribute("aria-expanded", String(expanded));
    });

    document.querySelectorAll(".nav-link").forEach((link) => {
      link.addEventListener("click", () => {
        $("nav-menu").classList.remove("open");
        $("hamburger-btn").setAttribute("aria-expanded", "false");
      });
    });

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      $("install-pwa-btn").classList.remove("hidden");
    });

    $("install-pwa-btn").addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      $("install-pwa-btn").classList.add("hidden");
    });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
