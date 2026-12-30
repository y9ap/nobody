const { app, BrowserWindow } = require('electron')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="512" height="512"><rect width="48" height="48" rx="11"/><g transform="translate(9.600 8.800) scale(1.2)" fill="#f1f1ee"><rect x="7.500" y="2" width="9" height="9"/><path d="M2 22v-1.500a7 7 0 0 1 7-7h6a7 7 0 0 1 7 7V22z"/></g></svg>'
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, webPreferences: { offscreen: { deviceScaleFactor: 1 } } })
  await win.loadURL(`data:text/html,${encodeURIComponent(`<body style="margin:0;overflow:hidden">${svg}`)}`)
  await new Promise(done => setTimeout(done, 500))
  const image = await win.webContents.capturePage()
  writeFileSync(join(__dirname, '..', 'assets', 'icon.png'), image.resize({ width: 512, height: 512 }).toPNG())
  app.quit()
})
