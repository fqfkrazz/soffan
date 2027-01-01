/* All that the page can ask of the computer. app/js/host.js tells what each of them is for. */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const DEVICES = { win32: 'Windows', darwin: 'Mac', linux: 'Linux' };

contextBridge.exposeInMainWorld('SoffanHost', {
  kind: 'desktop',
  device: DEVICES[process.platform] || 'Computer',
  address: () => ipcRenderer.sendSync('address'),
  launch: (name, value) => ipcRenderer.invoke('launch', String(name), String(value)),
  probe: (address, path, ms) => ipcRenderer.invoke('probe', String(address), String(path), Number(ms)),
  fullScreen: () => ipcRenderer.send('full-screen'),
  leave: () => ipcRenderer.send('leave')
});
