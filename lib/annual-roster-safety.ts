export type AnnualTerm = { id: string; start_date: string; end_date: string }
export type AnnualMember = { vehicle_plate: string; customer_name: string; notes?: string | null; rental_type?: string | null }
export type CurrentRental = {
  id: string
  vehicle_plate: string
  customer_name: string
  system_term_id?: string | null
  system_cycle_end_date?: string | null
}

export function taipeiDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(now)
}

export function annualImportWindow(term: AnnualTerm, today: string) {
  const start = Date.parse(term.start_date + 'T00:00:00Z')
  const end = Date.parse(term.end_date + 'T00:00:00Z')
  const current = Date.parse(today + 'T00:00:00Z')
  if (![start, end, current].every(Number.isFinite) || end < start) return 'invalid'
  if (current > end) return 'expired'
  if (current < start - 60 * 86400000) return 'too_early'
  if (current < start) return 'staged'
  return 'effective'
}

export const plateKey = (plate: string) => plate.replace(/[\s-]/g, '').toUpperCase()
const nameKey = (name: string) => name.replace(/\s/g, '').trim()
const extension = (m: AnnualMember) => /展期/.test([m.notes, m.rental_type].filter(Boolean).join(' '))

// Use only the formal system cycle; legacy roster dates are payment/report data.
export function planAnnualRoster<M extends AnnualMember, R extends CurrentRental>(
  members: M[], current: R[], term: AnnualTerm
) {
  const incoming = new Map<string, M>()
  const active = new Map<string, R>()
  const errors: string[] = []
  const renewals: { member: M; rental: R }[] = []
  const newMembers: { member: M; rental?: R }[] = []
  const alreadyCurrent: R[] = []
  const retained: R[] = []
  const expired: R[] = []
  if (!members.length) errors.push('年度名單無資料')
  for (const m of members) {
    const key = plateKey(m.vehicle_plate || '')
    if (!key || !nameKey(m.customer_name || '')) { errors.push('名單有空白車牌或姓名'); continue }
    if (incoming.has(key)) errors.push('年度名單有重複車牌：' + m.vehicle_plate)
    incoming.set(key, m)
  }
  for (const r of current) {
    const key = plateKey(r.vehicle_plate || '')
    if (!key || active.has(key)) errors.push('目前月租有空白或重複車牌：' + r.vehicle_plate)
    active.set(key, r)
  }
  for (const [key, member] of incoming) {
    const rental = active.get(key)
    if (rental && nameKey(rental.customer_name) !== nameKey(member.customer_name)) {
      errors.push('同車牌姓名不同，須人工確認：' + member.vehicle_plate)
      continue
    }
    if (rental?.system_term_id === term.id) { alreadyCurrent.push(rental); continue }
    if (rental && (!rental.system_cycle_end_date || rental.system_cycle_end_date >= term.start_date)) {
      errors.push('現有正式租期尚未結束或不明，須人工確認：' + member.vehicle_plate)
      continue
    }
    if (extension(member)) {
      if (!rental) errors.push('展期找不到原月租：' + member.vehicle_plate)
      else renewals.push({ member, rental })
    } else newMembers.push({ member, rental })
  }
  for (const [key, rental] of active) {
    if (incoming.has(key) || rental.system_term_id === term.id) {
      if (!incoming.has(key)) retained.push(rental)
      continue
    }
    if (rental.system_cycle_end_date && rental.system_cycle_end_date < term.start_date) expired.push(rental)
    else retained.push(rental)
  }
  return { errors, renewals, newMembers, alreadyCurrent, retained, expired }
}
