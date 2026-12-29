import { BRAND } from '@/lib/brand'
import {
  INSPECTION_SAMPLES, SAMPLE_NUMBERS, sheetVerdict,
  type BalloonSheet, type BalloonSheetPatch, type InspectionSignoff, type TighteningPeriod,
} from '@/lib/balloon'
import {
  EMPTY_TIGHTENING_PERIOD, FORM_META_FIELDS, FORM_NOTES, FORM_REQUIREMENT_COUNT, FORM_SPEC_LABELS,
  REPORT_COLUMN_WIDTHS, REPORT_TITLE, TIGHTENING_SLOTS, formRemarks,
} from './_report-layout'
import styles from './print/report.module.css'

type EditableForm = { sheet: BalloonSheet; edit?: (patch: BalloonSheetPatch) => void }

function InlineField({ label, value, change, type = 'text' }: {
  label: string; value?: string; change?: (value: string) => void; type?: 'text' | 'date'
}) {
  return change
    ? <input aria-label={label} type={type} value={value || ''} onChange={(e) => change(e.target.value)} />
    : <span>{value || '＿＿＿＿'}</span>
}

export function InspectionHeading({ sheet, edit }: EditableForm) {
  const field = (key: typeof FORM_META_FIELDS[number][0] | 'orderNo' | 'batchNo' | 'formRevision', label: string) => (
    <InlineField label={label} value={sheet[key]} change={edit && ((value) => edit({ [key]: value }))} />
  )
  return (
    <header className={styles.heading}>
      <div className={styles.titleBar}>
        <strong>{BRAND.legalName}</strong>
        {edit ? <h2>{REPORT_TITLE}</h2> : <h1>{REPORT_TITLE}</h1>}
        <label className={styles.version}>版本　{field('formRevision', '表单版本')}</label>
      </div>
      <div className={styles.order}>
        <label>订单号　{field('orderNo', '订单号')}</label>
        <label>生产批次　{field('batchNo', '生产批次')}</label>
      </div>
      <div className={styles.details}>
        {FORM_META_FIELDS.map(([key, label]) => (
          <label key={key}><span>{label}</span>{field(key, label)}</label>
        ))}
        <label><span>抽样数量</span><strong>{INSPECTION_SAMPLES}</strong></label>
      </div>
    </header>
  )
}

export function InspectionColumns({ editable = false }: { editable?: boolean }) {
  const widths = editable ? [...REPORT_COLUMN_WIDTHS, 7] : REPORT_COLUMN_WIDTHS
  const total = widths.reduce((sum, width) => sum + width, 0)
  return (
    <colgroup>
      {widths.map((width, i) => <col key={i} style={{ width: `${width / total * 100}%` }} />)}
    </colgroup>
  )
}

export function InspectionTableHead({ editable = false }: { editable?: boolean }) {
  return (
    <thead>
      <tr>
        <th colSpan={FORM_REQUIREMENT_COUNT + 1}>检验规范</th>
        <th colSpan={INSPECTION_SAMPLES + 1} className={styles.divider}>供应商检验</th>
        <th colSpan={INSPECTION_SAMPLES + 2} className={styles.divider}>进料检验</th>
        {editable && <th rowSpan={3}><span className="sr-only">操作</span></th>}
      </tr>
      <tr>
        <th rowSpan={2} scope="col">序号</th>
        <th rowSpan={2} scope="col">检验项目</th>
        <th colSpan={3}>标准规格</th>
        <th rowSpan={2} scope="col">加严项</th>
        <th rowSpan={2} scope="col">关键特性</th>
        <th rowSpan={2} scope="col">检查仪器及检查方法</th>
        <th colSpan={INSPECTION_SAMPLES + 1} className={styles.divider}>供应商填写</th>
        <th colSpan={INSPECTION_SAMPLES + 2} className={styles.divider}>收货方填写</th>
      </tr>
      <tr>
        {FORM_SPEC_LABELS.map((label) => <th key={label} scope="col">{label}</th>)}
        {SAMPLE_NUMBERS.map((n) => <th key={n} scope="col" className={n === 1 ? styles.divider : undefined}>{n}</th>)}
        <th scope="col">V++</th>
        {SAMPLE_NUMBERS.map((n) => <th key={`receiving-${n}`} scope="col" className={n === 1 ? styles.divider : undefined}>{n}</th>)}
        <th scope="col">V++</th>
        <th scope="col">检测方法</th>
      </tr>
    </thead>
  )
}

export function InspectionFooter({ sheet, edit }: EditableForm) {
  const signoff = sheet.signoff ?? {}
  const verdict = sheetVerdict(sheet)
  const remarks = formRemarks(sheet)
  const set = (patch: InspectionSignoff) => edit?.({ signoff: { ...signoff, ...patch } })
  const signoffField = (
    key: Exclude<keyof InspectionSignoff, 'tightening' | 'receivingResult'>, label: string, type?: 'date',
  ) => <InlineField label={label} value={signoff[key]} type={type} change={edit && ((value) => set({ [key]: value }))} />
  const periodField = (index: number, key: keyof TighteningPeriod, label: string) => (
    <InlineField label={`第${index + 1}组${label}`} type={key === 'number' ? 'text' : 'date'}
      value={signoff.tightening?.[index]?.[key]}
      change={edit && ((value) => set({
        tightening: TIGHTENING_SLOTS.map((slot) => slot === index
          ? { ...(signoff.tightening?.[slot] ?? EMPTY_TIGHTENING_PERIOD), [key]: value }
          : signoff.tightening?.[slot] ?? EMPTY_TIGHTENING_PERIOD),
      }))} />
  )
  return (
    <footer className={styles.footer}>
      <section className={styles.notes}>
        <b>注</b>
        {FORM_NOTES.map((note, i) => <p key={note}>{i + 1}．{note}</p>)}
        <div className={styles.dates}>
          {TIGHTENING_SLOTS.map((i) => (
            <div key={i}>
              <label>加严项序号 {periodField(i, 'number', '加严项序号')}</label>
              <label>起始日期 {periodField(i, 'start', '起始日期')}</label>
              <label>结束日期 {periodField(i, 'end', '结束日期')}</label>
            </div>
          ))}
        </div>
        {edit && <label className={styles.remarkEntry}>备注 <textarea rows={2} value={sheet.note} onChange={(e) => edit({ note: e.target.value })} /></label>}
        {!edit && remarks && <p className="whitespace-pre-wrap">备注　{remarks}</p>}
      </section>
      <div className={styles.approval}>
        <strong>检验规范审批</strong>
        <div className={styles.review}>
          <div>
            <label>客户　<InlineField label="客户" value={sheet.customer} change={edit && ((customer) => edit({ customer }))} /></label>
            <label>客户质量审核　{signoffField('customerReviewer', '客户质量审核人')}</label>
            <label>日期　{signoffField('customerReviewedAt', '客户审核日期', 'date')}</label>
          </div>
          <div>
            <span>供应商　{sheet.supplier || '＿＿＿＿'}</span>
            <label>供应商质量经理　{signoffField('supplierReviewer', '供应商质量经理')}</label>
            <label>日期　{signoffField('supplierReviewedAt', '供应商审核日期', 'date')}</label>
          </div>
        </div>
        <div className={styles.receipt}>
          <b>收货检验结果确认</b>
          <div className={styles.choices}>
            {([['OK', '合格'], ['NG', '不合格']] as const).map(([value, text]) => (
              <label key={value}>
                {edit
                  ? <input type="checkbox" checked={signoff.receivingResult === value}
                      onChange={(e) => set({ receivingResult: e.target.checked ? value : '' })} />
                  : (signoff.receivingResult === value ? '☑ ' : '□ ')}
                {text}
              </label>
            ))}
            <label>说明　{signoffField('receivingNote', '收货检验说明')}</label>
          </div>
          <div className={styles.receivingSignature}>
            <label>收货检验员　{signoffField('receivingInspector', '收货检验员')}</label>
            <label>日期　{signoffField('receivingAt', '收货检验日期', 'date')}</label>
          </div>
        </div>
      </div>
      <div className={styles.footerLine}>
        <label>发布日期　{signoffField('releasedAt', '发布日期', 'date')}</label>
        <label>文件编号／版本号　{signoffField('documentNo', '文件编号')}／{sheet.formRevision || '＿＿＿＿'}</label>
      </div>
      <div className={styles.footerLine}>
        <span>供应商结论　<strong className={verdict === '不合格' ? styles.failed : undefined}>{verdict || (edit ? '待检' : '＿＿＿＿')}</strong></span>
        {edit ? (
          <>
            <span>检验员　{sheet.inspector}</span>
            <label>
              检验日期
              <InlineField label="供应商检验日期" type="date" value={sheet.inspectedAt}
                change={(inspectedAt) => edit({ inspectedAt })} />
            </label>
          </>
        ) : (
          <span>检验员／日期　{sheet.inspector}　{sheet.inspectedAt}</span>
        )}
        <span>工单号　{sheet.jobNo}</span>
        <span>图纸编号　{sheet.drawingNo}</span>
        <span>材料　{sheet.material}</span>
      </div>
    </footer>
  )
}
