import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { getBalloonSheet } from '@/lib/balloon-store'
import { judge, rowVerdict, sheetVerdict } from '@/lib/balloon'
import { BRAND } from '@/lib/brand'
import { withBase } from '@/lib/base-path'
import { PrintButton } from '@/app/_print_button'
import { RECEIVING_SAMPLES, REPORT_TITLE, REQUIREMENT_COLUMNS, reportColumnWidths, reportDetails } from '../_report-layout'
import styles from './report.module.css'

export const dynamic = 'force-dynamic'

// 质检报表 —— 气泡图打出来的那张纸: 表头、带编号气泡的图纸、逐项检验表、
// 结论、签字。一个气泡一行, 编号对得上图。
export default async function BalloonReportPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireUser()
  const { id } = await params
  const s = await getBalloonSheet(id)
  if (!s) notFound()
  const verdict = sheetVerdict(s)
  const samples = Array.from({ length: s.samples }, (_, i) => i + 1)
  const receiving = Array.from({ length: RECEIVING_SAMPLES }, (_, i) => i + 1)
  const widths = reportColumnWidths(s.samples)
  const totalWidth = widths.reduce((total, width) => total + width, 0)

  return (
    <>
      <PrintButton />
      <article className={`doc ${styles.report}`}>
        {/* 带气泡的图纸 —— 气泡位置按图的比例叠上去, 打出来跟屏幕上一样。 */}
        <section className={styles.drawing}>
          <div className={styles.imageBox}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={withBase(s.imageUrl)} alt={s.title} />
            {s.balloons.map((b) => (
              <span
                key={b.n}
                className={styles.bubble}
                style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%` }}
              >
                {b.n}
              </span>
            ))}
          </div>
        </section>

        <header className={styles.heading}>
          <p>{BRAND.legalName}</p>
          <h1>{REPORT_TITLE}</h1>
          <dl className={styles.details}>
            {reportDetails(s).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </header>

        <table className={styles.grid}>
          <colgroup>
            {widths.map((width, i) => <col key={i} style={{ width: `${width / totalWidth * 100}%` }} />)}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={3} scope="col">序号</th>
              <th colSpan={REQUIREMENT_COLUMNS.length}>检验要求</th>
              <th colSpan={samples.length + 1}>供方检验</th>
              <th colSpan={receiving.length + 2}>进料检验</th>
            </tr>
            <tr>
              <th rowSpan={2} scope="col">检验项目</th>
              <th colSpan={4}>标准规格</th>
              <th rowSpan={2} scope="col">关键特性</th>
              <th rowSpan={2} scope="col">检验方法</th>
              <th colSpan={samples.length}>供方抽样</th>
              <th rowSpan={2} scope="col">判定</th>
              <th colSpan={receiving.length}>收货抽样</th>
              <th rowSpan={2} scope="col">判定</th>
              <th rowSpan={2} scope="col">复检方法</th>
            </tr>
            <tr>
              {REQUIREMENT_COLUMNS.slice(1, 5).map(({ label }) => <th key={label} scope="col">{label}</th>)}
              {samples.map((n) => <th key={n} scope="col">{n}</th>)}
              {receiving.map((n) => <th key={`receiving-${n}`} scope="col">{n}</th>)}
            </tr>
          </thead>
          <tbody>
            {s.balloons.map((b) => {
              const v = rowVerdict(b, s.samples)
              return (
                <tr key={b.n} style={{ breakInside: 'avoid' }}>
                  <td>{b.n}</td>
                  <td>{b.kind}</td>
                  <td>{b.spec}</td>
                  <td className="mono">{b.nominal}</td>
                  <td className="mono">{b.tolUp}</td>
                  <td className="mono">{b.tolDown}</td>
                  <td>{b.critical ? '是' : ''}</td>
                  <td>{b.gauge}</td>
                  {samples.map((n, i) => {
                    const m = b.measured[i] ?? ''
                    return (
                      <td key={n} className={`mono ${judge(b, m) === 'NG' ? styles.failed : ''}`}>
                        {m}
                      </td>
                    )
                  })}
                  <td className={v === 'NG' ? styles.failed : undefined}>
                    {v === 'NG' ? '不合格' : v === 'OK' ? '合格' : ''}
                  </td>
                  {receiving.map((n) => <td key={n} />)}
                  <td />
                  <td />
                </tr>
              )
            })}
            {s.appearance.map((a, i) => (
              <tr key={`appearance-${i}`}>
                <td>{s.balloons.length + i + 1}</td>
                <td>{a.item || '外观'}</td>
                <td colSpan={REQUIREMENT_COLUMNS.length - 1} style={{ textAlign: 'left' }}>{a.req}</td>
                <td colSpan={samples.length} style={{ textAlign: 'left' }}>{a.note}</td>
                <td className={a.result === 'NG' ? styles.failed : undefined}>
                  {a.result === 'OK' ? '合格' : a.result === 'NG' ? '不合格' : ''}
                </td>
                {receiving.map((n) => <td key={n} />)}
                <td />
                <td />
              </tr>
            ))}
          </tbody>
        </table>

        <footer className={styles.footer}>
          <div className={styles.summary}>
            <p className="whitespace-pre-wrap"><b>备注</b>　{s.note || '—'}</p>
            <p><b>供方结论</b>　<span className={verdict === '不合格' ? styles.failed : undefined}>{verdict || '—'}</span></p>
          </div>
          <div className={styles.signatures}>
            {['检验员', '供方审核', '批准', '收货复检人', '复检日期'].map((label) => <p key={label}>{label}<span /></p>)}
          </div>
          <div className={styles.receivingVerdict}>
            <b>收货复检结论</b>
            <span>□ 合格</span>
            <span>□ 不合格</span>
            <span>异常说明</span>
            <span className={styles.writeLine} />
          </div>
        </footer>
      </article>
    </>
  )
}
