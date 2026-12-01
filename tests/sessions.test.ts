import assert from 'node:assert/strict';
import test from 'node:test';
import { deviceLabel, maskIp, sessionLimitRu } from '../src/shared/sessions.ts';

test('центр сессий: устройство и браузер без утечки полного User-Agent', () => {
  assert.equal(
    deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'),
    'Chrome · Windows',
  );
  assert.match(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile Safari/604.1'), /Safari · iOS/);
  assert.equal(deviceLabel(''), 'Неизвестное устройство');
});

test('центр сессий: IP маскируется, полный адрес не попадает в UI', () => {
  assert.equal(maskIp('85.12.34.56'), '85.12.*.*');
  assert.equal(maskIp('::ffff:85.12.34.56'), '85.12.*.*');
  assert.equal(maskIp('2a01:4f8:1c1c::1'), '2a01:4f8:1c1c:…');
  assert.equal(maskIp(null), 'адрес скрыт');
  assert.equal(maskIp('not-an-ip'), 'адрес скрыт');
});

test('центр сессий: подпись лимита объясняет, что делать', () => {
  assert.match(sessionLimitRu(1, 20), /единственный/);
  assert.match(sessionLimitRu(4, 20), /4 из 20/);
  assert.match(sessionLimitRu(20, 20), /закройте/);
});
