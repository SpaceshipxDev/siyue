export const REPORT_TITLE = '零部件检验报告'
export const RECEIVING_SAMPLES = 5

export const REQUIREMENT_COLUMNS = [
  { label: '检验项目', width: 8 },
  { label: '图上标注', width: 17 },
  { label: '理论值', width: 8 },
  { label: '上公差', width: 8 },
  { label: '下公差', width: 8 },
  { label: '上限', width: 8 },
  { label: '下限', width: 8 },
  { label: '量具／方法', width: 12 },
]

export function reportColumnWidths(samples: number) {
  return [
    6,
    ...REQUIREMENT_COLUMNS.map(({ width }) => width),
    ...Array.from({ length: samples }, () => 9),
    10,
    ...Array.from({ length: RECEIVING_SAMPLES }, () => 9),
    10,
  ]
}
