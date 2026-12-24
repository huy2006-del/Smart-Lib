import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJwtUser } from '../../core/middleware/auth.js';
import { ipInCidr } from '../../core/network.js';

test('normalizeJwtUser đọc đúng claim thật của BE 1 (sub, grp, role, cps, nets, mfa, ver, staff_since)', () => {
  const user = normalizeJwtUser({
    sub: '11111111-1111-4111-8111-111111111111',
    grp: 'STAFF',
    typ: 'access',
    role: 'LIBRARIAN',
    cps: ['campus-cs1'],
    nets: ['10.20.0.0/16'],
    mfa: true,
    ver: 3,
    staff_since: 1766400000,
  });

  assert.equal(user.id, '11111111-1111-4111-8111-111111111111');
  assert.equal(user.readerGroup, 'STAFF');
  assert.equal(user.role, 'LIBRARIAN');
  assert.deepEqual(user.campusIds, ['campus-cs1']);
  assert.deepEqual(user.networks, ['10.20.0.0/16']);
  assert.equal(user.mfa, true);
  assert.equal(user.tokenVersion, 3);
  assert.equal(user.staffSince, 1766400000);
  assert.equal(user.isStaff, true);
});

test('ipInCidr kiểm tra đúng dải IPv4 CIDR và IPv4-mapped IPv6', () => {
  assert.equal(ipInCidr('10.20.5.12', '10.20.0.0/16'), true);
  assert.equal(ipInCidr('::ffff:10.20.5.12', '10.20.0.0/16'), true);
  assert.equal(ipInCidr('192.168.1.5', '10.20.0.0/16'), false);
  assert.equal(ipInCidr('127.0.0.1', '127.0.0.1/32'), true);
});
