import type { BalloonSheet } from '@/lib/balloon'

export const REPORT_TITLE = '零部件检验报告'
export const RECEIVING_SAMPLES = 5
export const REPORT_FIELDS = [
  ['jobNo', '工单号'],
  ['batchNo', '生产批次'],
  ['supplier', '供应商'],
  ['customer', '客户'],
  ['drawingNo', '图纸编号'],
  ['title', '零件名称'],
  ['drawingRevision', '图纸版本'],
  ['lotQuantity', '本批数量'],
  ['material', '材料'],
  ['samples', '抽检数量'],
  ['inspector', '检验员'],
  ['inspectedAt', '检验日期'],
] as const

export function reportDetails(sheet: BalloonSheet) {
  return REPORT_FIELDS.map(([key, label]) => [label, key === 'samples' ? `${sheet.samples} 件` : sheet[key] || ''] as const)
}

export const REQUIREMENT_COLUMNS = [
  { label: '检验项目', width: 8 },
  { label: '图上标注', width: 15 },
  { label: '理论值', width: 8 },
  { label: '上公差', width: 8 },
  { label: '下公差', width: 8 },
  { label: '关键特性', width: 8 },
  { label: '检验方法', width: 12 },
]

export function reportColumnWidths(samples: number) {
  return [
    6,
    ...REQUIREMENT_COLUMNS.map(({ width }) => width),
    ...Array.from({ length: samples }, () => 9),
    10,
    ...Array.from({ length: RECEIVING_SAMPLES }, () => 9),
    10,
    11,
  ]
}
