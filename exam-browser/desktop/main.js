const { app, BrowserWindow, globalShortcut, dialog } = require('electron');
const fs = require('fs');
const path = require('path');

function loadConfigFile() {
  const candidates = [
    path.join(process.cwd(), 'niskala-exambrowser.niskala-cbt.json'),
    path.join(app.getPath('userData'), 'niskala-exambrowser.niskala-cbt.json'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        // ignore invalid json
      }
    }
  }
  return {
    serverUrl: process.env.NISKALA_CBT_URL || 'http://localhost:3000',
    kioskPin: process.env.NISKALA_KIOSK_PIN || '202699',
    blockScreenshot: true,
    lockTaskMode: true,
  };
}

let mainWindow = null;

function createKioskWindow() {
  const cfg = loadConfigFile();
  mainWindow = new BrowserWindow({
    kiosk: Boolean(cfg.lockTaskMode !== false),
    fullscreen: true,
    alwaysOnTop: Boolean(cfg.lockTaskMode !== false),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      devTools: false,
    },
  });

  if (cfg.blockScreenshot !== false) {
    mainWindow.setContentProtection(true);
  }

  mainWindow.webContents.setUserAgent(
    `${mainWindow.webContents.getUserAgent()} NiskalaExamBrowser/1.0`
  );

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.loadURL(cfg.serverUrl);

  globalShortcut.register('CommandOrControl+Shift+Q', async () => {
    const res = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Batal', 'Keluar'],
      defaultId: 0,
      title: 'Keluar Niskala Exam Browser',
      message: `Konfirmasi keluar dari sesi Exam Browser? (PIN Kiosk Proktor: ${cfg.kioskPin ? 'aktif' : '-'})`,
    });
    if (res.response === 1) {
      app.exit(0);
    }
  });
}

app.whenReady().then(createKioskWindow);
app.on('will-quit', () => globalShortcut.unregisterAll());
