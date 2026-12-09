/**
 * Google Play In-App Updates (flexible flow) via @capawesome/capacitor-app-update.
 *
 *   const updater = createUpdater({ ui, i18n, save });
 *   updater.check(); // called after home screen is shown; silent no-op on web/offline/errors
 */

import { h } from './ui.js';

export const UPDATE_AVAILABILITY = {
  UNKNOWN: 0,
  UPDATE_NOT_AVAILABLE: 1,
  UPDATE_AVAILABLE: 2,
  UPDATE_IN_PROGRESS: 3
};

export const INSTALL_STATUS = {
  UNKNOWN: 0,
  PENDING: 1,
  DOWNLOADING: 2,
  INSTALLING: 3,
  INSTALLED: 4,
  FAILED: 5,
  CANCELED: 6,
  DOWNLOADED: 11
};

export const RESULT_CODE = {
  OK: 0,
  CANCELED: 1,
  FAILED: 2,
  NOT_AVAILABLE: 3,
  NOT_ALLOWED: 4,
  INFO_MISSING: 5
};

export const UPDATE_DISMISS_MS = 24 * 60 * 60 * 1000;

function resolvePlugin(explicitPlugin) {
  const cap = globalThis.Capacitor;
  const platform = cap?.getPlatform?.();
  if (platform && platform !== 'android') return null;
  if (cap?.isNativePlatform && !cap.isNativePlatform()) return null;
  return explicitPlugin || cap?.Plugins?.AppUpdate || null;
}

function getVersionKey(info) {
  const raw = info?.availableVersionCode ?? info?.availableVersionName ?? info?.availableVersion;
  return raw != null && raw !== '' ? String(raw) : 'unknown';
}

function isDismissed(save, versionKey, currentTime) {
  const entry = save?.data?.updateDismissed;
  if (!entry || String(entry.version) !== versionKey) return false;
  return Number.isFinite(entry.at) && currentTime - entry.at < UPDATE_DISMISS_MS;
}

function recordDismiss(save, versionKey, currentTime) {
  if (!save?.data) return;
  save.data.updateDismissed = { version: versionKey, at: currentTime };
  save.persist?.(true);
}

export function createUpdater({ ui, i18n, save, autoCheck = true, plugin, now = Date.now } = {}) {
  const t = (key, vars) => (i18n?.t ? i18n.t(key, vars) : key);
  const makeEl = ui?.h || h;

  let checking = false;
  let hasChecked = false;
  let activeClose = null;
  let listenerHandle = null;
  let pendingOverlay = null;

  function canShowOnHome() {
    return typeof ui?.isHomeVisible === 'function' ? ui.isHomeVisible() : true;
  }

  async function removeListener() {
    const pending = listenerHandle;
    listenerHandle = null;
    if (!pending) return;
    try {
      const handle = await pending;
      await handle?.remove?.();
    } catch { /* ignore listener cleanup errors */ }
  }

  function closeActive() {
    const close = activeClose;
    activeClose = null;
    close?.();
  }

  function openOverlay(activePlugin, info, versionKey, initialStage) {
    if (!ui?.overlay) return false;
    if (!canShowOnHome()) {
      pendingOverlay = { activePlugin, info, versionKey, initialStage };
      return false;
    }
    pendingOverlay = null;

    let stage = initialStage;
    const versionLabel = info?.availableVersionName || info?.availableVersion || '';
    const msgEl = makeEl('p', { class: 'update-msg' }, '');
    const progressFill = makeEl('i', {});
    const progressBar = makeEl('div', { class: 'update-progress hidden' }, progressFill);
    const primaryBtn = makeEl('button', { type: 'button', class: 'btn primary', onclick: handlePrimary }, '');
    const laterBtn = makeEl('button', { type: 'button', class: 'btn ghost', onclick: handleLater }, t('update.later'));

    function setStage(nextStage, progressPct = null) {
      stage = nextStage;
      if (nextStage === 'downloading') {
        msgEl.textContent = progressPct != null
          ? t('update.downloadingProgress', { p: progressPct })
          : t('update.downloading');
        if (progressPct != null) {
          progressBar.classList.remove('hidden');
          progressFill.style.width = `${progressPct}%`;
        } else {
          progressBar.classList.add('hidden');
        }
        primaryBtn.disabled = true;
        primaryBtn.textContent = t('update.downloading');
        return;
      }

      progressBar.classList.add('hidden');
      primaryBtn.disabled = false;
      if (nextStage === 'downloaded') {
        msgEl.textContent = t('update.ready');
        primaryBtn.textContent = t('update.restart');
        return;
      }

      msgEl.textContent = t('update.message');
      primaryBtn.textContent = t('update.now');
    }

    function handleLater() {
      const wasDownloading = stage === 'downloading';
      closeActive();
      if (!wasDownloading) recordDismiss(save, versionKey, now());
    }

    async function handlePrimary() {
      if (stage === 'downloaded') {
        primaryBtn.disabled = true;
        save?.persist?.(true);
        try {
          await activePlugin.completeFlexibleUpdate?.();
        } catch {
          closeActive();
        }
        return;
      }

      if (stage !== 'available') return;
      setStage('downloading');

      await removeListener();
      if (typeof activePlugin.addListener === 'function') {
        try {
          listenerHandle = activePlugin.addListener('onFlexibleUpdateStateChange', (state) => {
            const status = state?.installStatus;
            if (status === INSTALL_STATUS.DOWNLOADING) {
              const total = Number(state?.totalBytesToDownload || 0);
              const done = Number(state?.bytesDownloaded || 0);
              const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((done / total) * 100))) : null;
              if (activeClose) setStage('downloading', pct);
              return;
            }
            if (status === INSTALL_STATUS.DOWNLOADED) {
              removeListener();
              if (activeClose) setStage('downloaded');
              else openOverlay(activePlugin, info, versionKey, 'downloaded');
              return;
            }
            if (status === INSTALL_STATUS.FAILED || status === INSTALL_STATUS.CANCELED) {
              removeListener();
              closeActive();
            }
          });
        } catch {
          listenerHandle = null;
        }
      }

      try {
        const res = await activePlugin.startFlexibleUpdate?.();
        if (res && res.code != null && res.code !== RESULT_CODE.OK) {
          await removeListener();
          closeActive();
        }
      } catch {
        await removeListener();
        closeActive();
      }
    }

    setStage(initialStage);

    activeClose = ui.overlay([
      makeEl('h2', {}, t('update.title')),
      versionLabel ? makeEl('div', { class: 'update-ver' }, t('update.version', { v: versionLabel })) : null,
      msgEl,
      progressBar,
      primaryBtn,
      laterBtn
    ], {
      cls: 'update',
      dismiss: () => {
        const wasDownloading = stage === 'downloading';
        activeClose = null;
        if (!wasDownloading) recordDismiss(save, versionKey, now());
      }
    });

    return true;
  }

  function onShowHome() {
    if (!pendingOverlay || activeClose || checking) return false;
    if (!canShowOnHome()) return false;
    const next = pendingOverlay;
    pendingOverlay = null;
    if (isDismissed(save, next.versionKey, now())) return false;
    return openOverlay(next.activePlugin, next.info, next.versionKey, next.initialStage);
  }

  async function check() {
    hasChecked = true;
    if (checking || activeClose) return false;
    pendingOverlay = null;

    const activePlugin = resolvePlugin(plugin);
    if (!activePlugin || typeof activePlugin.getAppUpdateInfo !== 'function') return false;

    checking = true;
    try {
      const info = await activePlugin.getAppUpdateInfo();
      if (!info) return false;

      const isDownloaded = info.installStatus === INSTALL_STATUS.DOWNLOADED;
      const isAvailable = info.updateAvailability === UPDATE_AVAILABILITY.UPDATE_AVAILABLE
        && info.flexibleUpdateAllowed !== false;
      if (!isDownloaded && !isAvailable) return false;

      const versionKey = getVersionKey(info);
      if (isDismissed(save, versionKey, now())) return false;

      return openOverlay(activePlugin, info, versionKey, isDownloaded ? 'downloaded' : 'available');
    } catch {
      return false;
    } finally {
      checking = false;
    }
  }

  const updater = {
    autoCheck,
    _hasChecked: () => hasChecked,
    _onShowHome: onShowHome,
    check
  };

  ui?.[Symbol.for('game-kit.updater')]?.bind?.(updater);
  return updater;
}
