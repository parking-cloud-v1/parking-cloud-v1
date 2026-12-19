'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { annualImportWindow, planAnnualRoster, taipeiDate } from '@/lib/annual-roster-safety'

type ParkingLot = {
  id: string
  name: string
}

type Roster = {
  id: string
  parking_lot_id: string
  roster_year: number
  title: string | null
  status: string
  created_at: string

  parking_lots?: {
    id: string
    name: string
  } | null
}

type ImportMember = {
  customer_code: string
  customer_name: string
  phone: string

  vehicle_plate: string

  vehicle_type:
    | 'car'
    | 'motorcycle'
    | 'heavy_motorcycle'

  rental_type: string

  start_date: string
  end_date: string

  monthly_fee: number

  transaction_no: string

  notes: string
}

const TYPE_KEYWORDS = [
  '里民',
  '身障',
  '一般',
  '老師汽車單月',
  '老師 機車',
  '老師機車',
  '重機',
  '機車',
]

function normalizeDate(value: string) {
  const v = value.trim()

  const match = v.match(
    /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/
  )

  if (!match) {
    return ''
  }

  return `${match[1]}-${match[2].padStart(
    2,
    '0'
  )}-${match[3].padStart(2, '0')}`
}

function normalizePlate(value: string) {
  return value
    .trim()
    .replace(/\s/g, '')
    .replace(/-/g, '')
    .toUpperCase()
}

function looksLikePhone(value: string) {
  return /^0\d[\d\-]{7,12}$/.test(
    value.replace(/\s/g, '')
  )
}

function detectVehicleType(
  rentalType: string,
  legacyType: string
):
  | 'car'
  | 'motorcycle'
  | 'heavy_motorcycle' {
  const value = `${rentalType} ${legacyType}`

  if (value.includes('重機')) {
    return 'heavy_motorcycle'
  }

  if (value.includes('機車')) {
    return 'motorcycle'
  }

  return 'car'
}

function splitCsvLine(line: string) {
  const result: string[] = []

  let field = ''
  let quoted = false

  for (let i = 0; i < line.length; i++) {
    const char = line[i]

    if (char === '"') {
      if (
        quoted &&
        line[i + 1] === '"'
      ) {
        field += '"'
        i++
      } else {
        quoted = !quoted
      }

      continue
    }

    if (char === ',' && !quoted) {
      result.push(field.trim())
      field = ''
      continue
    }

    field += char
  }

  result.push(field.trim())

  return result
}

async function decodeFile(file: File) {
  const buffer = await file.arrayBuffer()

  let value = ''

  try {
    value = new TextDecoder('big5').decode(buffer)
  } catch {
    value = new TextDecoder('utf-8').decode(buffer)
  }

  if ((value.match(/�/g) || []).length > 5) {
    value = new TextDecoder('utf-8').decode(buffer)
  }

  return value
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
}

async function parseLegacyRoster(
  file: File
): Promise<ImportMember[]> {
  const csv = await decodeFile(file)

  const lines = csv.split('\n')

  const members: ImportMember[] = []

  let current: ImportMember | null = null

  function finish() {
    if (!current) {
      return
    }

    if (
      current.vehicle_plate &&
      current.customer_name
    ) {
      members.push(current)
    }

    current = null
  }

  for (const raw of lines) {
    const line = raw.trim()

    if (!line) {
      continue
    }

    if (
      line.includes('客戶編號') &&
      line.includes('姓名')
    ) {
      continue
    }

    const cols = splitCsvLine(raw)

    const code =
      String(cols[0] || '').trim()

    const isMain =
      cols.length >= 8 &&
      /^\d+$/.test(code) &&
      Boolean(cols[1]) &&
      Boolean(cols[2])

    if (isMain) {
      finish()

      const [
        customerCode,
        plate,
        name,
        startRaw,
        endRaw,
        feeRaw,
        transactionNo,
        legacyType,
        ...notes
      ] = cols

      const originalNote =
        notes.join(',').trim()

      current = {
        customer_code:
          customerCode || '',

        customer_name:
          name?.trim() || '',

        phone:
          looksLikePhone(originalNote)
            ? originalNote
            : '',

        vehicle_plate:
          plate?.trim().toUpperCase() || '',

        vehicle_type:
          detectVehicleType(
            '',
            legacyType || ''
          ),

        rental_type: '',

        start_date:
          normalizeDate(startRaw || ''),

        end_date:
          normalizeDate(endRaw || ''),

        monthly_fee:
          Number(
            String(feeRaw || '')
              .replace(/,/g, '')
          ) || 0,

        transaction_no:
          transactionNo || '',

        notes:
          looksLikePhone(originalNote)
            ? ''
            : originalNote,
      }

      continue
    }

    if (!current) {
      continue
    }

    const type =
      TYPE_KEYWORDS.find(
        (keyword) =>
          line === keyword ||
          line.includes(keyword)
      )

    if (type) {
      current.rental_type = line

      current.vehicle_type =
        detectVehicleType(line, '')

      continue
    }

    if (looksLikePhone(line)) {
      if (!current.phone) {
        current.phone = line
      } else {
        current.notes = [
          current.notes,
          line,
        ]
          .filter(Boolean)
          .join(' / ')
      }

      continue
    }

    current.notes = [
      current.notes,
      line,
    ]
      .filter(Boolean)
      .join(' / ')
  }

  finish()

  return members
}

export default function AnnualRosterManager({
  parkingLots,
  rosters,
}: {
  parkingLots: ParkingLot[]
  rosters: Roster[]
}) {
  const router = useRouter()

  const fileRef =
    useRef<HTMLInputElement>(null)

  const currentYear =
    new Date().getFullYear()

  const [lotId, setLotId] =
    useState(parkingLots[0]?.id || '')

  const [year, setYear] =
    useState(currentYear)

  const [selectedRosterId, setSelectedRosterId] =
    useState('')

  const [preview, setPreview] =
    useState<ImportMember[]>([])

  const [fileName, setFileName] =
    useState('')

  const [busy, setBusy] =
    useState(false)

  const [message, setMessage] =
    useState('')

  const selectedRoster =
    rosters.find(
      (item) =>
        item.id === selectedRosterId
    )

  async function createRoster() {
    if (!lotId) {
      alert('請選擇停車場')
      return
    }

    if (!year) {
      alert('請輸入年度')
      return
    }

    setBusy(true)
    setMessage('')

    try {
      const supabase = createClient()

      const {
        data: { user },
      } =
        await supabase.auth.getUser()

      if (!user) {
        alert('請重新登入')
        return
      }

      const {
        data,
        error,
      } = await supabase
        .from('monthly_lottery_rosters')
        .insert({
          parking_lot_id: lotId,
          roster_year: year,
          title: `${year} 年度抽籤總表`,
          status: 'draft',
          created_by: user.id,
        })
        .select('id')
        .single()

      if (error) {
        if (
          error.message.includes(
            'duplicate'
          )
        ) {
          setMessage(
            '這個停車場已經有此年度的抽籤總表。'
          )
        } else {
          setMessage(
            `建立失敗：${error.message}`
          )
        }

        return
      }

      setMessage('年度抽籤總表建立完成。')

      setSelectedRosterId(data.id)

      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  async function chooseFile(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const file =
      event.target.files?.[0]

    if (!file) {
      return
    }

    setBusy(true)
    setMessage('')
    setFileName(file.name)

    try {
      const rows =
        await parseLegacyRoster(file)

      setPreview(rows)

      setMessage(
        `已辨識 ${rows.length} 筆年度抽籤資料，請確認後再儲存。`
      )
    } catch (error: any) {
      setMessage(
        `讀取失敗：${
          error?.message || '未知錯誤'
        }`
      )
    } finally {
      setBusy(false)
    }
  }

  async function saveRosterMembers() {
    if (!selectedRosterId) {
      alert('請先選擇年度抽籤總表')
      return
    }

    if (!preview.length) {
      alert('請先選擇 CSV')
      return
    }

    if (
      !window.confirm(
        `確定儲存 ${preview.length} 筆年度抽籤原始名單？\n\n如果這個年度已有資料，原名單會被這次匯入內容取代。`
      )
    ) {
      return
    }

    setBusy(true)
    setMessage('')

    try {
      const supabase = createClient()

      const {
        error: deleteError,
      } = await supabase
        .from('monthly_lottery_members')
        .delete()
        .eq(
          'roster_id',
          selectedRosterId
        )

      if (deleteError) {
        setMessage(
          `清除舊名單失敗：${deleteError.message}`
        )
        return
      }

      const rows = preview.map(
        (item) => ({
          roster_id:
            selectedRosterId,

          customer_code:
            item.customer_code || null,

          customer_name:
            item.customer_name,

          phone:
            item.phone || null,

          vehicle_plate:
            item.vehicle_plate,

          vehicle_type:
            item.vehicle_type,

          rental_type:
            item.rental_type || null,

          start_date:
            item.start_date || null,

          end_date:
            item.end_date || null,

          monthly_fee:
            item.monthly_fee,

          transaction_no:
            item.transaction_no || null,

          notes:
            item.notes || null,
        })
      )

      for (
        let i = 0;
        i < rows.length;
        i += 300
      ) {
        const chunk =
          rows.slice(i, i + 300)

        const { error } =
          await supabase
            .from('monthly_lottery_members')
            .insert(chunk)

        if (error) {
          setMessage(
            `儲存失敗：${error.message}`
          )
          return
        }
      }

      setMessage(
        `年度原始名單已保存，共 ${rows.length} 筆。下一步可按「比對新租期（不寫入）」。`
      )

      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  // Preview is intentionally read-only until transactional activation is ready.
  // This keeps the existing live payment cycle and any mid-term additions intact.
  async function applyRoster() {
    if (!selectedRoster) return setMessage('請先選擇年度抽籤總表')
    setBusy(true)
    setMessage('正在比對正式租期及年度名單…')
    try {
      const supabase = createClient()
      const rosterYear = selectedRoster.roster_year < 1911
        ? selectedRoster.roster_year + 1911 : selectedRoster.roster_year
      const { data: terms, error: termError } = await supabase
        .from('parking_lot_rental_terms')
        .select('id,start_date,end_date')
        .eq('parking_lot_id', selectedRoster.parking_lot_id)
        .gte('start_date', rosterYear + '-01-01')
        .lte('start_date', rosterYear + '-12-31')
      if (termError) throw termError
      if (terms?.length !== 1) throw new Error('找不到唯一對應的新年度正式租期，請先確認租期設定。')
      const term = terms[0]
      const windowState = annualImportWindow(term, taipeiDate())
      if (windowState === 'invalid' || windowState === 'expired') throw new Error('此租期已到期或日期不正確，不可套用。')
      if (windowState === 'too_early') throw new Error('最早可於新租期開始前 60 天預備年度名單。')
      // Supabase select responses may be limited to 1000 rows, so explicitly page.
      const members: ImportMember[] = []
      const currentRentals: any[] = []
      if (preview.length > 0) {
        members.push(...preview)
      } else {
        for (let offset = 0; ; offset += 500) {
          const { data, error } = await supabase.from('monthly_lottery_members').select('*')
            .eq('roster_id', selectedRoster.id).order('id').range(offset, offset + 499)
          if (error) throw error
          members.push(...(data || []))
          if (!data || data.length < 500) break
        }
      }
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from('monthly_rentals')
          .select('id,vehicle_plate,customer_name,system_term_id,system_cycle_end_date')
          .eq('parking_lot_id', selectedRoster.parking_lot_id)
          .neq('rental_status', 'cancelled').order('id').range(offset, offset + 499)
        if (error) throw error
        currentRentals.push(...(data || []))
        if (!data || data.length < 500) break
      }
      const result = planAnnualRoster(members, currentRentals, term)
      setMessage([
        '僅比對預覽：未變更任何月租、租期、繳費或合約資料。',
        '正式新租期：' + term.start_date + ' ～ ' + term.end_date,
        windowState === 'staged' ? '尚未生效，現行月租不變。' : '新租期已生效；本測試版暫不執行正式切換。',
        '展期：' + result.renewals.length + ' 筆；新名單：' + result.newMembers.length + ' 筆；已在新租期：' + result.alreadyCurrent.length + ' 筆。',
        '保留現有／中途加入：' + result.retained.length + ' 筆；舊正式租期已到期（待核對）：' + result.expired.length + ' 筆。',
        ...result.errors.map((error) => '需確認：' + error),
      ].join('\n'))
    } catch (error: any) {
      setMessage('比對失敗：' + (error?.message || '未知錯誤'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>
          建立年度抽籤總表
        </h2>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns:
              'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 14,
            marginTop: 16,
          }}
        >
          <div className="field">
            <label>停車場</label>

            <select
              value={lotId}
              onChange={(e) =>
                setLotId(e.target.value)
              }
            >
              {parkingLots.map(
                (lot) => (
                  <option
                    key={lot.id}
                    value={lot.id}
                  >
                    {lot.name}
                  </option>
                )
              )}
            </select>
          </div>

          <div className="field">
            <label>年度</label>

            <input
              type="number"
              value={year}
              min={2020}
              max={2100}
              onChange={(e) =>
                setYear(
                  Number(e.target.value)
                )
              }
            />
          </div>
        </div>

        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={createRoster}
          style={{
            marginTop: 14,
          }}
        >
          建立年度總表
        </button>
      </div>

      <div className="card" style={{ marginTop: 20 }}>
        <strong>年度租期切換測試</strong>
        <p>先用虛構資料確認 60 天預備、展期及中途新增戶保護，不會改動正式資料。</p>
        <a href="/dashboard/monthly-rentals/annual-rosters/preview">開啟測試畫面</a>
      </div>
      <div
        className="card"
        style={{
          marginTop: 20,
        }}
      >
        <h2 style={{ marginTop: 0 }}>
          已建立年度總表
        </h2>

        <div className="field">
          <label>
            選擇要管理的年度
          </label>

          <select
            value={selectedRosterId}
            onChange={(e) => {
              setSelectedRosterId(
                e.target.value
              )
              setPreview([])
              setFileName('')
              setMessage('')
            }}
          >
            <option value="">
              請選擇
            </option>

            {rosters.map(
              (roster) => (
                <option
                  key={roster.id}
                  value={roster.id}
                >
                  {roster.parking_lots?.name ||
                    '停車場'}{' '}
                  ｜ {roster.roster_year} 年
                  ｜{' '}
                  {roster.status === 'active'
                    ? '目前使用'
                    : roster.status ===
                        'history'
                      ? '歷史'
                      : '草稿'}
                </option>
              )
            )}
          </select>
        </div>

        {selectedRoster && (
          <>
            <div
              style={{
                marginTop: 18,
                padding: 14,
                borderRadius: 10,
                background: '#f8fafc',
              }}
            >
              <strong>
                {selectedRoster.parking_lots?.name}
              </strong>

              <div style={{ marginTop: 4 }}>
                {selectedRoster.roster_year}{' '}
                年度抽籤總表
              </div>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".csv,.CSV"
              onChange={chooseFile}
              style={{
                display: 'none',
              }}
            />

            <div
              style={{
                display: 'flex',
                gap: 8,
                flexWrap: 'wrap',
                marginTop: 16,
              }}
            >
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() =>
                  fileRef.current?.click()
                }
              >
                選擇年度總表 CSV
              </button>

              {preview.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={
                    saveRosterMembers
                  }
                >
                  儲存年度原始名單
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={applyRoster}
                style={{
                  padding: '9px 14px',
                  borderRadius: 8,
                  border:
                    '1px solid #0f172a',
                  background: '#fff',
                  cursor: 'pointer',
                }}
              >
                比對新租期（不寫入）
              </button>
            </div>

            {fileName && (
              <p>
                已選擇：{fileName}
              </p>
            )}
          </>
        )}

        {message && (
          <div
            style={{
              marginTop: 16,
              padding: 12,
              borderRadius: 8,
              background: '#f8fafc',
              whiteSpace: 'pre-line',
            }}
          >
            {message}
          </div>
        )}
      </div>

      {preview.length > 0 && (
        <div
          className="card"
          style={{
            marginTop: 20,
          }}
        >
          <h2 style={{ marginTop: 0 }}>
            年度名單預覽
          </h2>

          <p className="muted">
            共 {preview.length} 筆
          </p>

          <div
            style={{
              overflowX: 'auto',
            }}
          >
            <table
              style={{
                width: '100%',
                minWidth: 1100,
                borderCollapse:
                  'collapse',
              }}
            >
              <thead>
                <tr>
                  <th>客戶編號</th>
                  <th>姓名</th>
                  <th>電話</th>
                  <th>車牌</th>
                  <th>車種</th>
                  <th>類型</th>
                  <th>租用期間</th>
                  <th>金額</th>
                </tr>
              </thead>

              <tbody>
                {preview
                  .slice(0, 200)
                  .map(
                    (item, index) => (
                      <tr
                        key={index}
                        style={{
                          borderTop:
                            '1px solid #e5e7eb',
                        }}
                      >
                        <td
                          style={{
                            padding: 8,
                          }}
                        >
                          {item.customer_code}
                        </td>

                        <td
                          style={{
                            padding: 8,
                          }}
                        >
                          {item.customer_name}
                        </td>

                        <td
                          style={{
                            padding: 8,
                          }}
                        >
                          {item.phone || '-'}
                        </td>

                        <td
                          style={{
                            padding: 8,
                            fontWeight: 700,
                          }}
                        >
                          {item.vehicle_plate}
                        </td>

                        <td
                          style={{
                            padding: 8,
                          }}
                        >
                          {item.vehicle_type ===
                          'car'
                            ? '汽車'
                            : item.vehicle_type ===
                                'motorcycle'
                              ? '機車'
                              : '重機'}
                        </td>

                        <td
                          style={{
                            padding: 8,
                          }}
                        >
                          {item.rental_type ||
                            '-'}
                        </td>

                        <td
                          style={{
                            padding: 8,
                            whiteSpace:
                              'nowrap',
                          }}
                        >
                          {item.start_date} ～{' '}
                          {item.end_date}
                        </td>

                        <td
                          style={{
                            padding: 8,
                          }}
                        >
                          $
                          {item.monthly_fee.toLocaleString()}
                        </td>
                      </tr>
                    )
                  )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
