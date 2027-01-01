// Runs the app's background service in a process of its own, as the TV does. Used by inner.js.
// Each message is the data of a launch. What the service does with the TV is sent back.
const path = require('path');
let data = [];
global.tizen = {
  application: {
    getCurrentApplication: () => ({
      appInfo: { packageId: 'SoffanTV01' },
      getRequestedAppControl: () => ({ appControl: { data } }),
      exit: () => setTimeout(() => process.exit(0), 50)
    })
  },
  messageport: { requestRemoteMessagePort: (app, port) => ({ sendMessage: (m) => process.send({ port, text: m[0].value }) }) }
};
global.webapis = { preview: { setPreviewData: (json, ok) => { process.send({ tiles: JSON.parse(json).sections.length }); setTimeout(ok, 50); } } };
const service = require(path.join(__dirname, '..', 'app', 'service', 'service.js'));
service.onStart();
process.on('message', (launch) => { data = launch; service.onRequest(); });
process.on('disconnect', () => process.exit(0));
