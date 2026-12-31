import config from '../app.json';

const { android } = config.expo;

test('asks Android only for what it uses, and its data does not leave in a backup', () => {
  expect(android.allowBackup).toBe(false);
  expect(android.blockedPermissions).toEqual(
    expect.arrayContaining(['android.permission.NFC', 'android.permission.SYSTEM_ALERT_WINDOW']),
  );
  expect(android).not.toHaveProperty('permissions');
});
