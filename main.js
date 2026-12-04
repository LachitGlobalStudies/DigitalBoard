const { app, BrowserWindow, Menu, ipcMain, desktopCapturer, session } = require('electron');
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');

let ytFfmpegProcess = null;

// Start Direct YouTube RTMP Stream
ipcMain.on('start-direct-yt-stream', (event, streamKey) => {
  if (ytFfmpegProcess) {
    ytFfmpegProcess.kill('SIGINT');
    ytFfmpegProcess = null;
  }

  const rtmpUrl = `rtmp://a.rtmp.youtube.com/live2/${streamKey}`;

  const ffmpegArgs = [
    '-re',
    '-f', 'webm',
    '-i', 'pipe:0',                // Read WebM chunks from renderer
    '-c:v', 'libx264',
    '-preset', 'veryfast',         // Low CPU usage on Windows
    '-tune', 'zerolatency',
    '-maxrate', '2500k',
    '-bufsize', '5000k',
    '-pix_fmt', 'yuv420p',
    '-g', '60',                    // Keyframe every 2 seconds at 30fps (YouTube requirement)
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ar', '44100',
    '-f', 'flv',
    rtmpUrl
  ];

  ytFfmpegProcess = spawn(ffmpegPath, ffmpegArgs);

  ytFfmpegProcess.stderr.on('data', (data) => {
    const msg = data.toString();
    // Uncomment below to debug FFmpeg logs in terminal:
    // console.log('[FFmpeg]:', msg);
    if (msg.includes('Connection refused') || msg.includes('Invalid argument') || msg.includes('Error')) {
      console.error('[FFmpeg Error]:', msg);
    }
  });

  ytFfmpegProcess.on('close', (code) => {
    ytFfmpegProcess = null;
    if (!event.sender.isDestroyed()) {
      event.sender.send('direct-yt-stopped', code);
    }
  });

  ytFfmpegProcess.on('error', (err) => {
    ytFfmpegProcess = null;
    if (!event.sender.isDestroyed()) {
      event.sender.send('direct-yt-error', err.message);
    }
  });

  event.sender.send('direct-yt-started');
});

// Receive binary video chunks and write to FFmpeg stdin
ipcMain.on('direct-yt-chunk', (event, arrayBuffer) => {
  if (ytFfmpegProcess && ytFfmpegProcess.stdin.writable) {
    ytFfmpegProcess.stdin.write(Buffer.from(arrayBuffer));
  }
});

// Stop Stream
ipcMain.on('stop-direct-yt-stream', () => {
  if (ytFfmpegProcess) {
    ytFfmpegProcess.stdin.end();
    ytFfmpegProcess.kill('SIGINT');
    ytFfmpegProcess = null;
  }
});

let win;

function createWindow() {
 win = new BrowserWindow({
    width: 1280,
    height: 800,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webviewTag: true,
      backgroundThrottling: false // এটি অবশ্যই যোগ করবেন, নাহলে বোর্ডে লিখলে ক্লাস ডিসকানেক্ট হবে
    }
  });

  win.maximize();

// ১. পারমিশন চেক হ্যান্ডলার
session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
  return ['media', 'audioCapture', 'videoCapture', 'display-capture', 'notifications'].includes(permission);
});

// ২. পারমিশন রিকোয়েস্ট হ্যান্ডলার (একটিই রাখুন)
session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
  const allowed = ['media', 'audioCapture', 'videoCapture', 'display-capture', 'notifications'];
  callback(allowed.includes(permission));
});

// ৩. ডিভাইস পারমিশন হ্যান্ডলার
session.defaultSession.setDevicePermissionHandler(() => true);


  // 2. Handle Screen Sharing (getDisplayMedia) inside the webview
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      // Select the primary screen (entire screen)
      if (sources && sources.length > 0) {
        callback({ video: sources[0] });
      } else {
        callback({});
      }
    } catch (err) {
      console.error('Screen capture request failed:', err);
      callback({});
    }
  });

  // Handle prompt() / alert() inside webviews
  win.webContents.on('did-attach-webview', (event, webContents) => {
    webContents.on('ipc-message', (e, channel) => {});
  });
  // Application Menu
  const menuTemplate = [
    {
      label: 'File',
      submenu: [{ role: 'quit' }]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Toolbar',
          accelerator: 'CmdOrCtrl+H',
          click: () => {
            win.webContents.send('toggle-toolbar-from-menu');
          }
        },
        {
          label: 'Toggle Classroom Drawer',
          accelerator: 'F2',
          click: () => {
            win.webContents.send('toggle-classroom-view');
          }
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggledevtools' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Keyboard Shortcuts',
          accelerator: 'F1',
          click: () => {
            win.webContents.send('show-shortcuts-modal');
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(menuTemplate);
  Menu.setApplicationMenu(menu);

  win.loadFile('index.html');
}

// Screenshot capture bridge
ipcMain.on('capture-browser-window', async (event, bounds) => {
  try {
    const image = bounds 
      ? await win.capturePage(bounds) 
      : await win.capturePage();
    event.sender.send('browser-captured', image.toDataURL());
  } catch (err) {
    console.error('Capture failed:', err);
  }
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
