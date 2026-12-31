import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import configPlugins from 'expo/config-plugins';

// A release build only talks over TLS. To measure and demonstrate one against the server of this PC,
// which the phone reaches as "localhost" through the USB cable, that single name is allowed without
// it. The app that points to a real server gets nothing: this looks at the address it is built with.
const LOCAL_HOST = 'localhost';

const manifest = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:networkSecurityConfig="@xml/local_api"/>
</manifest>
`;

const securityConfig = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false"/>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">${LOCAL_HOST}</domain>
  </domain-config>
</network-security-config>
`;

function isLocalApi(address) {
  const url = URL.parse(address ?? '');
  return url?.protocol === 'http:' && url.hostname === LOCAL_HOST;
}

export default function withLocalApi(config) {
  return configPlugins.withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const folder = join(modConfig.modRequest.platformProjectRoot, 'app/src/release');
      await rm(folder, { recursive: true, force: true });
      if (isLocalApi(process.env.EXPO_PUBLIC_API_URL)) {
        await mkdir(join(folder, 'res/xml'), { recursive: true });
        await writeFile(join(folder, 'AndroidManifest.xml'), manifest);
        await writeFile(join(folder, 'res/xml/local_api.xml'), securityConfig);
      }
      return modConfig;
    },
  ]);
}
