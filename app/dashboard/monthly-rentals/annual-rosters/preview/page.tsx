'use client'

import { useState } from 'react'
import Link from 'next/link'
import { annualImportWindow, planAnnualRoster } from '@/lib/annual-roster-safety'

const term = { id: 'test-116', start_date: '2027-01-01', end_date: '2027-12-31' }
const roster = [
  { vehicle_plate: 'TEST-101', customer_name: '測試戶甲', notes: '展期' },
  { vehicle_plate: 'TEST-102', customer_name: '測試戶乙', notes: '' },
  { vehicle_plate: 'TEST-103', customer_name: '測試戶丙', notes: '' },
]
const current = [
  { id: 'a', vehicle_plate: 'TEST-101', customer_name: '測試戶甲', system_term_id: 'old', system_cycle_end_date: '2026-12-31' },
  { id: 'b', vehicle_plate: 'TEST-102', customer_name: '測試戶乙', system_term_id: 'old', system_cycle_end_date: '2026-12-31' },
  { id: 'c', vehicle_plate: 'TEST-104', customer_name: '中途新增戶', system_term_id: 'test-116', system_cycle_end_date: '2027-12-31' },
  { id: 'd', vehicle_plate: 'TEST-105', customer_name: '舊租期已到期戶', system_term_id: 'old', system_cycle_end_date: '2026-12-31' },
  { id: 'e', vehicle_plate: 'TEST-106', customer_name: '紙本租約待核對戶', system_term_id: null, system_cycle_end_date: null },
]
export default function AnnualRosterPreview() {
  const [date, setDate] = useState('2026-12-19')
  const [conflict, setConflict] = useState(false)
  const plan = planAnnualRoster(conflict ? [...roster, { ...roster[0] }] : roster, current, term)
  const status = annualImportWindow(term, date)
  const states = {
    invalid: '日期不正確', expired: '此期別已結束', too_early: '尚未達提前 60 天日期',
    staged: '可預備名單，現行月租保持不變', effective: '已達新租期生效日，可進行正式切換前檢查',
  }
  const categories = [
    ['展期', plan.renewals.map(r => r.member.vehicle_plate)],
    ['新年度月租', plan.newMembers.map(r => r.member.vehicle_plate)],
    ['已在新租期', plan.alreadyCurrent.map(r => r.vehicle_plate)],
    ['保留現有／中途新增', plan.retained.map(r => r.vehicle_plate)],
    ['舊正式租期到期（待核對）', plan.expired.map(r => r.vehicle_plate)],
  ] as const
  return <div>
    <Link href="/dashboard/monthly-rentals/annual-rosters">← 返回年度抽籤總表</Link>
    <h1 style={{marginTop:18}}>年度租期切換測試</h1>
    <p className="muted">使用虛構月租戶，不會連接或更新正式月租、付款及合約。</p>
    <div className="card" style={{display:'grid',gap:12}}>
      <strong>116 年度｜2027/01/01 – 2027/12/31</strong>
      <label>模擬操作日期 <input type="date" value={date} onChange={e=>setDate(e.target.value)} /></label>
      <label><input type="checkbox" checked={conflict} onChange={e=>setConflict(e.target.checked)} /> 模擬名單車牌重複</label>
      <div style={{background:'#eff6ff',color:'#1e40af',padding:12,borderRadius:8}}>{states[status]}</div>
      {plan.errors.length > 0 && <div role="alert" style={{background:'#fef2f2',color:'#991b1b',padding:12,borderRadius:8}}>不可切換：{plan.errors.join('；')}</div>}
    </div>
    <div className="card" style={{marginTop:16,overflowX:'auto'}}>
      <h2>名單比對結果</h2>
      <table style={{width:'100%',borderCollapse:'collapse'}}>
        <thead><tr><th style={{textAlign:'left'}}>判斷</th><th style={{textAlign:'left'}}>筆數</th><th style={{textAlign:'left'}}>測試車牌</th></tr></thead>
        <tbody>{categories.map(([label,plates])=><tr key={label} style={{borderTop:'1px solid #e2e8f0'}}><td style={{padding:'12px 0'}}>{label}</td><td>{plates.length}</td><td>{plates.join('、') || '—'}</td></tr>)}</tbody>
      </table>
    </div>
  </div>
}
