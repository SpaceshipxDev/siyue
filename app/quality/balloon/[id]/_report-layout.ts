import {
  INSPECTION_SAMPLES, SAMPLE_NUMBERS, judge, qualitativeResult,
  type AppearanceItem, type BalloonSheet, type InspectionColumns, type TighteningPeriod,
} from '@/lib/balloon'

export const REPORT_TITLE = '零部件检验报告'
export const FORM_REQUIREMENT_COUNT = 7
export const FORM_SPEC_LABELS = ['理论值', '上限', '下限']
export const FORM_META_FIELDS = [
  ['supplier', '供应商'],
  ['partNo', '物料编号'],
  ['title', '物料名称'],
  ['drawingRevision', '图纸版本号'],
  ['lotQuantity', '本批数量'],
] as const
export const FORM_NOTES = [
  '检验结果有数值的填写实际检测值，无数值的填写 OK／NG。上限、下限填写相对理论值的偏差。',
  '加严项标为「Y」的，在下方填写实施加严的起止日期。',
]

export const EMPTY_TIGHTENING_PERIOD: TighteningPeriod = { number: '', start: '', end: '' }
export const TIGHTENING_SLOTS = [0, 1, 2, 3] as const

export function formDetails(sheet: BalloonSheet) {
  return [
    ...FORM_META_FIELDS.map(([key, label]) => [label, sheet[key] || ''] as const),
    ['抽样数量', String(INSPECTION_SAMPLES)] as const,
  ]
}

export function displayReading(value: string) {
  return qualitativeResult(value) || value.trim()
}

export function appearanceNote(item: AppearanceItem) {
  return [item.result && '原判定 ' + item.result, item.note].filter(Boolean).join('　')
}

function inspectionResults(
  row: InspectionColumns & { measured?: string[] },
  check: (value: string) => 'OK' | 'NG' | '',
) {
  const measured = SAMPLE_NUMBERS.map((n) => displayReading(row.measured?.[n - 1] ?? ''))
  const incoming = SAMPLE_NUMBERS.map((n) => displayReading(row.incoming?.[n - 1] ?? ''))
  return {
    measured,
    incoming,
    supplierVpp: row.supplierVpp || '',
    incomingVpp: row.incomingVpp || '',
    incomingMethod: row.incomingMethod || '',
    failures: measured.map((value) => check(value) === 'NG'),
    incomingFailures: incoming.map((value) => check(value) === 'NG'),
  }
}

export function formRows(sheet: BalloonSheet) {
  const rows = [
    ...sheet.balloons.map((b) => ({
      number: b.n,
      category: b.kind as string,
      categorySpan: 1,
      spec: b.nominal || b.spec,
      up: b.tolUp,
      down: b.tolDown,
      tightened: b.tightened === true,
      critical: b.critical === true,
      method: b.gauge,
      mergedSpec: false,
      ...inspectionResults(b, (value) => judge(b, value)),
    })),
    ...sheet.appearance.map((a, i) => ({
      number: sheet.balloons.length + i + 1,
      category: a.item || '外观',
      categorySpan: 1,
      spec: a.req,
      up: '',
      down: '',
      tightened: a.tightened === true,
      critical: a.critical === true,
      method: a.gauge || '',
      mergedSpec: true,
      ...inspectionResults(a, qualitativeResult),
    })),
  ]
  let start = 0
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].category !== rows[start].category) {
      start = i
    } else {
      rows[start].categorySpan++
      rows[i].categorySpan = 0
    }
  }
  return rows
}

export function formRemarks(sheet: BalloonSheet) {
  const remarks = sheet.appearance.flatMap((item, i) => {
    const note = appearanceNote(item)
    return note ? [`第${sheet.balloons.length + i + 1}项　${note}`] : []
  })
  return [sheet.note, ...remarks].filter(Boolean).join('\n')
}

export const REPORT_COLUMN_WIDTHS = [
  7, 12, 13, 9, 9, 9, 14, 17,
  ...SAMPLE_NUMBERS.map(() => 9), 10,
  ...SAMPLE_NUMBERS.map(() => 9), 10, 11,
]
