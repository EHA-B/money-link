import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import { createBackendContainer, type BackendContainer } from './container';
import { initDatabase } from './db/dbManager';
import { createSqliteKnex } from './db/knex';
import { registerAllIpcHandlers } from './ipc';
import { logger } from './utils/logger';

let mainWindow: BrowserWindow | null = null;
let container: BackendContainer | null = null;

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  return event.sender === mainWindow.webContents;
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  // Security hardening (Rule 46): block arbitrary navigation & popups
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && targetUrl.startsWith(devUrl)) return;
    if (targetUrl.startsWith('file://')) return;
    event.preventDefault();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    const placeholderHtml = path.join(app.getAppPath(), 'src', 'renderer', 'index.html');
    void win.loadFile(placeholderHtml);
  }

  return win;
}

async function bootstrap(): Promise<void> {
  const userDataDir = app.getPath('userData');
  const dbFilePath = process.env.MONEY_LINK_DB_PATH
    ? path.resolve(process.env.MONEY_LINK_DB_PATH)
    : path.join(userDataDir, 'money-link.db');
  const backupDir = path.join(userDataDir, 'backups');

  const knex = createSqliteKnex(dbFilePath);
  await initDatabase(knex, { dbFilePath, backupDir });

  container = createBackendContainer(knex);
  registerAllIpcHandlers(ipcMain, container, isTrustedSender);
  mainWindow = createMainWindow();

  logger.info('app.started', { dbFilePath });
}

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

app.on('before-quit', () => {
  if (container) {
    void container.db.destroy();
    container = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
