import assert from 'node:assert/strict'
import { cacChiSo, docSoLuong, docDanhSach, demLenhTreo, demSuCoMo } from './chi-so.ts'

assert.deepEqual(cacChiSo('ADMIN'), ['muon', 'tra', 'in', 'qua-han', 'treo', 'su-co'])
assert.deepEqual(cacChiSo('LIBRARIAN'), cacChiSo('ADMIN'))
assert.deepEqual(cacChiSo('SUPPORT_L2'), ['in', 'treo', 'su-co'])
assert.deepEqual(cacChiSo('ACCOUNTANT'), ['in', 'su-co'])
assert.equal(docSoLuong(0), 0)
for (const v of [null, undefined, '0', -1, 0.5, NaN]) assert.throws(() => docSoLuong(v))
assert.throws(() => docDanhSach(null))
assert.equal(demLenhTreo([{ campus_id: 'a' }, { campus_id: 'b' }, { campus_id: 'a' }], 'a'), 2)
assert.throws(() => demLenhTreo([{}], 'a'))
assert.equal(demSuCoMo([
  { ended_at: null, auto_end_at: '2027-01-01T00:00:00Z' },
  { ended_at: null, auto_end_at: '2026-12-29T00:00:00Z' },
  { ended_at: '2026-12-29T00:00:00Z', auto_end_at: '2027-01-01T00:00:00Z' },
], Date.parse('2026-12-30T00:00:00Z')), 1)
assert.throws(() => demSuCoMo([{ ended_at: null, auto_end_at: 'bad' }]))
console.log('PASS: phân quyền, số liệu, lệnh treo và sự cố đang mở.')
