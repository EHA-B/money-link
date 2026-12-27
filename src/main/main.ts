import { app, BrowserWindow, dialog, ipcMain, Menu, session, type IpcMainInvokeEvent } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AppError } from '../shared/errors';
import { createBackendContainer, type BackendContainer } from './container';
import { initDatabase } from './db/dbManager';
import { createSqliteKnex } from './db/knex';
import { registerAllIpcHandlers } from './ipc';
import { configureFileLogging, logger } from './utils/logger';

let mainWindow: BrowserWindow | null = null;
let container: BackendContainer | null = null;
let allowedDevOrigin: string | null = null;
let allowedRendererDir: string | null = null;
let isShuttingDown = false;

const STRICT_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';";

function resolveDevOrigin(): string | null {
  if (app.isPackaged) return null;
  const raw = process.env.VITE_DEV_SERVER_URL;
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function isAllowedTargetUrl(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    if (allowedDevOrigin && parsed.origin === allowedDevOrigin) {
      return true;
    }
    if (parsed.protocol === 'file:' && allowedRendererDir) {
      const targetPath = path.resolve(decodeURIComponent(parsed.pathname.replace(/^\/([a-zA-Z]:)/, '$1')));
      const dirPrefix = path.resolve(allowedRendererDir).toLowerCase() + path.sep;
      return targetPath.toLowerCase().startsWith(dirPrefix);
    }
    return false;
  } catch {
    return false;
  }
}

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (event.sender !== mainWindow.webContents) return false;
  if (!event.senderFrame || event.senderFrame !== mainWindow.webContents.mainFrame) return false;
  return isAllowedTargetUrl(event.senderFrame.url);
}

function resolveRendererEntry(): { mode: 'url'; value: string } | { mode: 'file'; value: string } {
  const devOrigin = resolveDevOrigin();
  if (devOrigin && process.env.VITE_DEV_SERVER_URL) {
    allowedDevOrigin = devOrigin;
    return { mode: 'url', value: process.env.VITE_DEV_SERVER_URL };
  }

  const prodEntry = path.join(app.getAppPath(), 'dist-renderer', 'index.html');
  if (fs.existsSync(prodEntry)) {
    allowedRendererDir = path.dirname(prodEntry);
    return { mode: 'file', value: prodEntry };
  }

  if (app.isPackaged) {
    throw new Error(`Packaged renderer entrypoint missing: ${prodEntry}`);
  }

  // Dev-only fallback to unstyled IPC harness when dist-renderer has not been built yet
  const devHarness = path.join(app.getAppPath(), 'src', 'renderer', 'index.html');
  allowedRendererDir = path.dirname(devHarness);
  return { mode: 'file', value: devHarness };
}

function configureSessionSecurity(): void {
  const defaultSession = session.defaultSession;

  // Deny all Chromium permission requests by default (camera, mic, geolocation, etc.)
  defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  defaultSession.setPermissionCheckHandler(() => false);

  // Inject strict Content-Security-Policy header on responses
  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...(details.responseHeaders ?? {}) };
    if (!app.isPackaged && allowedDevOrigin && details.url.startsWith(allowedDevOrigin)) {
      callback({ responseHeaders });
      return;
    }
    responseHeaders['Content-Security-Policy'] = [STRICT_CSP];
    callback({ responseHeaders });
  });
}

function createMainWindow(): BrowserWindow {
  const entry = resolveRendererEntry();

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged
    }
  });

  if (app.isPackaged) {
    Menu.setApplicationMenu(null);
  }

  // Block arbitrary navigation & popups
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedTargetUrl(targetUrl)) {
      event.preventDefault();
    }
  });

  if (entry.mode === 'url') {
    void win.loadURL(entry.value);
  } else {
    void win.loadURL(pathToFileURL(entry.value).toString());
  }

  return win;
}

async function bootstrap(): Promise<void> {
  configureFileLogging(app.getPath('logs'));
  configureSessionSecurity();

  const userDataDir = app.getPath('userData');
  const dbFilePath = process.env.MONEY_LINK_DB_PATH
    ? path.resolve(process.env.MONEY_LINK_DB_PATH)
    : path.join(userDataDir, 'money-link.db');
  const backupDir = path.join(userDataDir, 'backups');

  const knex = createSqliteKnex(dbFilePath);
  await initDatabase(knex, { dbFilePath, backupDir });

  container = createBackendContainer(knex, { dbFilePath, backupDir });

  const backupDialogs = {
    pickSavePath: async (): Promise<string | null> => {
      const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      const defaultPath = path.join(
        backupDir,
        `money-link-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`
      );
      const res = parent
        ? await dialog.showSaveDialog(parent, {
            title: 'Save Database Backup',
            defaultPath,
            filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }]
          })
        : await dialog.showSaveDialog({
            title: 'Save Database Backup',
            defaultPath,
            filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }]
          });
      return res.canceled || !res.filePath ? null : res.filePath;
    },
    pickOpenPath: async (title: string): Promise<string | null> => {
      const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      const res = parent
        ? await dialog.showOpenDialog(parent, {
            title,
            properties: ['openFile'],
            filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }]
          })
        : await dialog.showOpenDialog({
            title,
            properties: ['openFile'],
            filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }]
          });
      return res.canceled || res.filePaths.length === 0 ? null : (res.filePaths[0] ?? null);
    }
  };

  const getContainer = (): BackendContainer => {
    if (!container) {
      throw new AppError('INTERNAL_ERROR', 'Backend container is not initialized');
    }
    return container;
  };

  const restoreHooks = {
    closeCurrentDb: async (): Promise<void> => {
      if (container) {
        const dbToClose = container.db;
        container = null;
        await dbToClose.destroy();
      }
    },
    reopenDb: async (restoredPath: string): Promise<void> => {
      const nextKnex = createSqliteKnex(restoredPath);
      await initDatabase(nextKnex, { dbFilePath: restoredPath, backupDir });
      container = createBackendContainer(nextKnex, { dbFilePath: restoredPath, backupDir });
      logger.info('app.db_reopened_after_restore', { dbFilePath: restoredPath });
    }
  };

  registerAllIpcHandlers(ipcMain, getContainer, isTrustedSender, { backupDialogs, restoreHooks });
  mainWindow = createMainWindow();

  logger.info('app.started', { dbFilePath, packaged: app.isPackaged });
}

// Enforce single instance so two processes never corrupt the same SQLite database
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    bootstrap().catch((err: unknown) => {
      logger.error('app.bootstrap_failed', {
        message: err instanceof Error ? err.message : String(err)
      });
      app.quit();
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && container) {
        mainWindow = createMainWindow();
      }
    });
  });

  app.on('before-quit', (event) => {
    if (isShuttingDown || !container) return;
    event.preventDefault();
    isShuttingDown = true;
    const dbToClose = container.db;
    container = null;
    void dbToClose
      .destroy()
      .catch((err: unknown) => {
        logger.error('app.db_close_failed', {
          message: err instanceof Error ? err.message : String(err)
        });
      })
      .finally(() => {
        app.exit(0);
      });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
