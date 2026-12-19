import test from 'node:test'
import assert from 'node:assert/strict'
import { annualImportWindow, planAnnualRoster, taipeiDate } from '../lib/annual-roster-safety.ts'
const term = { id:'new', start_date:'2027-01-01', end_date:'2027-12-31' }
const member = (plate: string, notes = '', name = '測試人') => ({ vehicle_plate:plate, customer_name:name, notes })
const rental = (plate: string, end: string|null, id='old', name='測試人') => ({ id:plate, vehicle_plate:plate, customer_name:name, system_term_id:id, system_cycle_end_date:end })
test('60-day window stages until official start and rejects outdated rosters', () => {
  assert.equal(annualImportWindow(term,'2026-11-01'),'too_early')
  assert.equal(annualImportWindow(term,'2026-11-02'),'staged')
  assert.equal(annualImportWindow(term,'2026-12-31'),'staged')
  assert.equal(annualImportWindow(term,'2027-01-01'),'effective')
  assert.equal(annualImportWindow(term,'2028-01-01'),'expired')
})
test('Taiwan date switches at local midnight', () => {
  assert.equal(taipeiDate(new Date('2026-12-31T16:00:00Z')), '2027-01-01')
})
test('renewal requires explicit marker, distinguishes new roster entries', () => {
  const p=planAnnualRoster([member('AAA-123','展期'),member('BBB-123'),member('CCC-123')],[rental('AAA123','2026-12-31'),rental('BBB123','2026-12-31')],term)
  assert.equal(p.errors.length,0)
  assert.equal(p.renewals.length,1)
  assert.equal(p.newMembers.length,2)
})
test('reimport preserves current-term and midterm additions; only old formally expired rows are candidates', () => {
  const p=planAnnualRoster([member('AAA123')],[rental('AAA123','2027-12-31','new'),rental('MID123','2027-12-31','new'),rental('UNK123',null),rental('OLD123','2026-12-31')],term)
  assert.equal(p.alreadyCurrent.length,1)
  assert.equal(p.retained.length,2)
  assert.equal(p.expired.length,1)
})
test('duplicates, missing extensions and owner conflicts block application', () => {
  const p=planAnnualRoster([member('AAA-123'),member('AAA123'),member('BBB123','展期'),member('CCC123')],[rental('CCC123','2026-12-31','old','另一人')],term)
  assert.equal(p.errors.length,3)
})
