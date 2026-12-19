'use client'

import { useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { taipeiDate } from '@/lib/annual-roster-safety'

type Term = {
  id: string
  parking_lot_id: string
  term_name: string
  start_date: string
  end_date: string
  is_active: boolean
  source: string | null
  notes: string | null
  created_at?: string | null
}

export default function RentalTermManager({
  lotId,
  lotName,
  initialTerms,
}: {
  lotId: string
  lotName: string
  initialTerms: Term[]
}) {
  const [terms, setTerms] = useState<Term[]>(initialTerms)
  const [termName, setTermName] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  const todayText = taipeiDate()
  const activeTerm = useMemo(
    () =>
      terms.find(
        (item) => item.start_date <= todayText && item.end_date >= todayText
      ) || null,
    [terms, todayText]
  )

  async function reload() {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('parking_lot_rental_terms')
      .select('*')
      .eq('parking_lot_id', lotId)
      .order('start_date', { ascending: false })

    if (error) {
      setMessage('讀取租期失敗：' + error.message)
      return
    }

    setTerms((data || []) as Term[])
  }

  async function addTerm() {
    if (!termName.trim()) return setMessage('請輸入期別名稱')
    if (!startDate || !endDate) return setMessage('請輸入租期開始與結束日')
    if (endDate < startDate) return setMessage('租期結束日不可早於開始日')

    setSaving(true)
    setMessage('')
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const isCurrentTerm = startDate <= todayText && endDate >= todayText

    try {
      if (isCurrentTerm) {
        const { error: closeError } = await supabase
          .from('parking_lot_rental_terms')
          .update({ is_active: false, updated_by: user?.id || null })
          .eq('parking_lot_id', lotId)
          .eq('is_active', true)

        if (closeError) throw closeError
      }

      const { data: createdTerm, error } = await supabase
        .from('parking_lot_rental_terms')
        .insert({
          parking_lot_id: lotId,
          term_name: termName.trim(),
          start_date: startDate,
          end_date: endDate,
          is_active: isCurrentTerm,
          source: 'lottery',
          notes: notes.trim() || null,
          created_by: user?.id || null,
          updated_by: user?.id || null,
        })
        .select('id,start_date,end_date')
        .single()

      if (error || !createdTerm) throw error || new Error('租期建立後讀取失敗')

      if (isCurrentTerm) {
        const { error: rentalSyncError } = await supabase
          .from('monthly_rentals')
          .update({
            system_term_id: createdTerm.id,
            system_cycle_start_date: createdTerm.start_date,
            system_cycle_end_date: createdTerm.end_date,
            updated_at: new Date().toISOString(),
          })
          .eq('parking_lot_id', lotId)
          .neq('rental_status', 'cancelled')

        if (rentalSyncError) throw rentalSyncError
      }

      setTermName('')
      setStartDate('')
      setEndDate('')
      setNotes('')
      setMessage(isCurrentTerm ? '租期已建立，並設為目前有效期別。' : '未來租期已建立；尚未到生效日，不會切換目前租期。')
      await reload()
    } catch (error: any) {
      setMessage('建立租期失敗：' + (error?.message || '未知錯誤'))
    } finally {
      setSaving(false)
    }
  }

  async function activate(id: string) {
    setSaving(true)
    setMessage('')
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()

    try {
      const term = terms.find((item) => item.id === id)
      if (!term) throw new Error('找不到要啟用的租期')
      if (!(term.start_date <= todayText && term.end_date >= todayText)) {
        throw new Error('只有今天實際落在日期範圍內的租期才能設為目前使用。')
      }

      const { error: closeError } = await supabase
        .from('parking_lot_rental_terms')
        .update({ is_active: false, updated_by: user?.id || null })
        .eq('parking_lot_id', lotId)
        .eq('is_active', true)
      if (closeError) throw closeError


      const { error } = await supabase
        .from('parking_lot_rental_terms')
        .update({ is_active: true, updated_by: user?.id || null })
        .eq('id', id)
        .eq('parking_lot_id', lotId)
      if (error) throw error

      const { error: rentalSyncError } = await supabase
        .from('monthly_rentals')
        .update({
          system_term_id: term.id,
          system_cycle_start_date: term.start_date,
          system_cycle_end_date: term.end_date,
          updated_at: new Date().toISOString(),
        })
        .eq('parking_lot_id', lotId)
        .neq('rental_status', 'cancelled')

      if (rentalSyncError) throw rentalSyncError

      setMessage('已切換目前有效租期，並同步到本場使用中的月租戶。')
      await reload()
    } catch (error: any) {
      setMessage('切換租期失敗：' + (error?.message || '未知錯誤'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <div className="card" style={{ marginTop: 18 }}>
        <div style={{ fontSize: 13, color: '#64748b' }}>目前工作停車場</div>
        <h2 style={{ margin: '4px 0 0' }}>{lotName}</h2>
        <div style={{ marginTop: 8, color: activeTerm ? '#166534' : '#b45309' }}>
          {activeTerm
            ? `目前租期：${activeTerm.term_name}｜${activeTerm.start_date} ～ ${activeTerm.end_date}`
            : '目前尚未設定有效租期。請先設定租期；未設定前舊月票名單不得建立新月租戶。'}
        </div>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <h2 style={{ marginTop: 0 }}>新增抽籤／年度租期</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 14 }}>
          <div className="field">
            <label>期別名稱 *</label>
            <input value={termName} onChange={(e) => setTermName(e.target.value)} placeholder="例如：115年度汽車月租" />
          </div>
          <div className="field">
            <label>租期開始 *</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="field">
            <label>租期結束 *</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="field">
            <label>備註</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="抽籤公告、期別說明等" />
          </div>
        </div>
        <button className="btn" type="button" onClick={addTerm} disabled={saving} style={{ marginTop: 14 }}>
          {saving ? '儲存中…' : '建立並設為目前租期'}
        </button>
      </div>

      {message && (
        <div className="card" style={{ marginTop: 18, whiteSpace: 'pre-line' }}>{message}</div>
      )}

      <div className="card" style={{ marginTop: 18 }}>
        <h2 style={{ marginTop: 0 }}>租期歷史</h2>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 760, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ textAlign: 'left' }}>
                <th style={{ padding: 8 }}>期別</th>
                <th style={{ padding: 8 }}>開始</th>
                <th style={{ padding: 8 }}>結束</th>
                <th style={{ padding: 8 }}>狀態</th>
                <th style={{ padding: 8 }}>備註</th>
                <th style={{ padding: 8 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => (
                <tr key={term.id} style={{ borderTop: '1px solid #e5e7eb' }}>
                  <td style={{ padding: 8, fontWeight: 700 }}>{term.term_name}</td>
                  <td style={{ padding: 8 }}>{term.start_date}</td>
                  <td style={{ padding: 8 }}>{term.end_date}</td>
                  <td style={{ padding: 8 }}>{term.is_active ? '目前使用' : '歷史期別'}</td>
                  <td style={{ padding: 8 }}>{term.notes || '-'}</td>
                  <td style={{ padding: 8 }}>
                    {!term.is_active && (
                      <button type="button" onClick={() => activate(term.id)} disabled={saving}>
                        設為目前租期
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {terms.length === 0 && (
                <tr><td colSpan={6} style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>尚無租期設定</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

