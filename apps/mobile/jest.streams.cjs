// Expo replaces some of the web streams and keeps the Response of Node, and the two do not mix.
// On the phone all of them come from Expo. Here all of them come from Node.
const streams = require('node:stream/web');

for (const name of ['ReadableStream', 'TransformStream', 'WritableStream', 'TextDecoderStream']) {
  Object.defineProperty(globalThis, name, {
    value: streams[name],
    writable: true,
    configurable: true,
  });
}
