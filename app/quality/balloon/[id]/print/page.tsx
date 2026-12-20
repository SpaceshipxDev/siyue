import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { getBalloonSheet } from '@/lib/balloon-store'
import { sheetVerdict } from '@/lib/balloon'
import { BRAND } from '@/lib/brand'
import { PrintButton } from '@/app/_print_button'
import {
  FORM_META_LABELS, FORM_NOTES, FORM_REQUIREMENT_COUNT, FORM_SPEC_LABELS, RECEIVING_SAMPLES,
  REPORT_TITLE, formDetails, formRows, reportColumnWidths,
} from '../_report-layout'
import styles from './report.module.css'

export const dynamic = 'force-dynamic'

export default async function BalloonReportPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireUser()
  const { id } = await params
  const sheet = await getBalloonSheet(id)
  if (!sheet) notFound()

  const verdict = sheetVerdict(sheet)
  const samples = Array.from({ length: sheet.samples }, (_, i) => i + 1)
  const receiving = Array.from({ length: RECEIVING_SAMPLES }, (_, i) => i + 1)
  const widths = reportColumnWidths(sheet.samples)
  const totalWidth = widths.reduce((total, width) => total + width, 0)
  const metadata = formDetails(sheet)

  return (
    <>
      <PrintButton />
      <article className={`doc ${styles.report}`}>
        <header className={styles.heading}>
          <div className={styles.titleBar}>
            <strong>{BRAND.legalName}</strong>
            <h1>{REPORT_TITLE}</h1>
            <span className={styles.version}>版本　{sheet.formRevision}</span>
          </div>
          <div className={styles.order}>
            <span>订单号　{sheet.orderNo || '__________'}</span>
            <span>生产批次　{sheet.batchNo || '__________'}</span>
          </div>
          <dl className={styles.details}>
            {FORM_META_LABELS.map((label, i) => (
              <div key={label}><dt>{label}</dt><dd>{metadata[i]}</dd></div>
            ))}
          </dl>
        </header>

        <table className={styles.grid}>
          <colgroup>
            {widths.map((width, i) => <col key={i} style={{ width: `${width / totalWidth * 100}%` }} />)}
          </colgroup>
          <thead>
            <tr>
              <th colSpan={FORM_REQUIREMENT_COUNT + 1}>检验规范</th>
              <th colSpan={samples.length + 1} className={styles.divider}>供应商检验</th>
              <th colSpan={receiving.length + 2} className={styles.divider}>进料检验</th>
            </tr>
            <tr>
              <th rowSpan={2} scope="col">序号</th>
              <th rowSpan={2} scope="col">检验项目</th>
              <th colSpan={3}>标准规格</th>
              <th rowSpan={2} scope="col">加严项</th>
              <th rowSpan={2} scope="col">关键特性</th>
              <th rowSpan={2} scope="col">检查仪器及检查方法</th>
              <th colSpan={samples.length + 1} className={styles.divider}>样本（供应商填写）</th>
              <th colSpan={receiving.length + 2} className={styles.divider}>样本（收货方填写）</th>
            </tr>
            <tr>
              {FORM_SPEC_LABELS.map((label) => <th key={label} scope="col">{label}</th>)}
              {samples.map((n) => <th key={n} scope="col" className={n === 1 ? styles.divider : undefined}>{n}</th>)}
              <th scope="col">V++</th>
              {receiving.map((n) => <th key={`receiving-${n}`} scope="col" className={n === 1 ? styles.divider : undefined}>{n}</th>)}
              <th scope="col">V++</th>
              <th scope="col">检测方法</th>
            </tr>
          </thead>
          <tbody>
            {formRows(sheet).map((row) => (
              <tr key={row.number}>
                <td>{row.number}</td>
                {row.categorySpan > 0 && <td rowSpan={row.categorySpan}>{row.category}</td>}
                {row.mergedSpec ? <td colSpan={3}>{row.spec}</td> : (
                  <><td>{row.spec}</td><td>{row.up}</td><td>{row.down}</td></>
                )}
                <td>{row.tightened ? 'Y' : ''}</td>
                <td>{row.critical ? 'Y' : ''}</td>
                <td>{row.method}</td>
                {row.mergedSpec ? (
                  <td colSpan={samples.length} className={`${styles.divider} ${row.failedNote ? styles.failed : ''}`}>{row.note}</td>
                ) : (
                  samples.map((n, i) => (
                    <td key={n} className={`${n === 1 ? styles.divider : ''} ${row.failures[i] ? styles.failed : ''}`}>
                      {row.measured[i]}
                    </td>
                  ))
                )}
                <td />
                {receiving.map((n) => <td key={n} className={n === 1 ? styles.divider : undefined} />)}
                <td /><td />
              </tr>
            ))}
          </tbody>
        </table>

        <footer className={styles.footer}>
          <section className={styles.notes}>
            <b>注</b>
            {FORM_NOTES.map((note, i) => <p key={note}>{i + 1}．{note}</p>)}
            <div className={styles.dates}>
              {Array.from({ length: 4 }, (_, i) => (
                <span key={i}>加严项序号　______　起始日期　__________　结束日期　__________</span>
              ))}
            </div>
            {sheet.note && <p className="whitespace-pre-wrap">备注　{sheet.note}</p>}
          </section>
          <div className={styles.approval}>
            <strong>检验规范审批</strong>
            <div>
              <p>客户　{sheet.customer}</p>
              <p>供应商　{sheet.supplier}</p>
            </div>
            <div>
              <p>客户质量审核／日期　________________</p>
              <p>供应商质量审核／日期　______________</p>
            </div>
            <div>
              <p>供应商结论　<span className={verdict === '不合格' ? styles.failed : undefined}>{verdict || '______'}</span></p>
              <p>检验员／日期　{sheet.inspector}　{sheet.inspectedAt}</p>
            </div>
            <div>
              <p><b>收货检验结果确认</b></p>
              <p>□ 合格　□ 不合格　说明　__________</p>
              <p>收货检验员／日期　________________</p>
            </div>
          </div>
          <div className={styles.footerLine}>
            <span>工单号　{sheet.jobNo}</span>
            <span>图纸编号　{sheet.drawingNo}</span>
            <span>材料　{sheet.material}</span>
          </div>
          <div className={styles.footerLine}>
            <span>发布日期　________________</span>
            <span>文件编号／版本号　________________ ／ {sheet.formRevision || '________'}</span>
          </div>
        </footer>
      </article>
    </>
  )
}
