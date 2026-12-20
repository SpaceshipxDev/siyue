import { judge, type BalloonSheet } from '@/lib/balloon'

export const REPORT_TITLE = '零部件检验报告'
export const RECEIVING_SAMPLES = 5
export const REPORT_FIELDS = [
  ['jobNo', '工单号'],
  ['orderNo', '订单号'],
  ['batchNo', '生产批次'],
  ['supplier', '供应商'],
  ['customer', '客户'],
  ['drawingNo', '图纸编号'],
  ['partNo', '物料编号'],
  ['title', '零件名称'],
  ['drawingRevision', '图纸版本'],
  ['formRevision', '表单版本'],
  ['lotQuantity', '本批数量'],
  ['material', '材料'],
  ['samples', '抽检数量'],
  ['inspector', '检验员'],
  ['inspectedAt', '检验日期'],
] as const

export const REQUIREMENT_COLUMNS = [
  { label: '检验项目', width: 8 },
  { label: '图上标注', width: 15 },
  { label: '理论值', width: 8 },
  { label: '上公差', width: 8 },
  { label: '下公差', width: 8 },
  { label: '加严项', width: 8 },
  { label: '关键特性', width: 8 },
  { label: '检验方法', width: 12 },
]

export const FORM_REQUIREMENT_COUNT = 7
export const FORM_SPEC_LABELS = ['理论值', '上限', '下限']
export const FORM_META_LABELS = ['供应商', '物料编号', '物料名称', '图纸版本号', '本批数量', '抽样数量']
export const FORM_NOTES = [
  '检验结果有数值的填实测值，无数值的填合格（OK）或不合格（NG）。标准规格栏的上限、下限填写相对理论值的偏差。',
  '加严项标为「Y」的，在下方填写加严起止日期。',
]

export function formDetails(sheet: BalloonSheet) {
  return [sheet.supplier, sheet.partNo, sheet.title, sheet.drawingRevision, sheet.lotQuantity, String(sheet.samples)]
}

export function formRows(sheet: BalloonSheet) {
  const rows = sheet.balloons.map((b) => ({
    number: b.n,
    category: b.kind as string,
    categorySpan: 1,
    spec: b.nominal || b.spec,
    up: b.tolUp,
    down: b.tolDown,
    tightened: b.tightened === true,
    critical: b.critical === true,
    method: b.gauge,
    measured: Array.from({ length: sheet.samples }, (_, i) => b.measured[i] ?? ''),
    failures: Array.from({ length: sheet.samples }, (_, i) => judge(b, b.measured[i] ?? '') === 'NG'),
    mergedSpec: false,
    note: '',
    failedNote: false,
  }))
  let start = 0
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].category !== rows[start].category) {
      start = i
    } else {
      rows[start].categorySpan++
      rows[i].categorySpan = 0
    }
  }
  return rows.concat(sheet.appearance.map((a, i) => ({
    number: sheet.balloons.length + i + 1,
    category: a.item || '外观',
    categorySpan: 1,
    spec: a.req,
    up: '',
    down: '',
    tightened: false,
    critical: false,
    method: '',
    measured: [],
    failures: [],
    mergedSpec: true,
    note: [a.result, a.note].filter(Boolean).join('　'),
    failedNote: a.result === 'NG',
  })))
}

export function reportColumnWidths(samples: number) {
  return [
    7, 12, 13, 9, 9, 9, 14, 17,
    ...Array.from({ length: samples }, () => 9),
    10,
    ...Array.from({ length: RECEIVING_SAMPLES }, () => 9),
    10,
    11,
  ]
}
