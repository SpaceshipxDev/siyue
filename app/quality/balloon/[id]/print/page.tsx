import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { getBalloonSheet } from '@/lib/balloon-store'
import { judge, limits, rowVerdict, sheetVerdict } from '@/lib/balloon'
import { BRAND } from '@/lib/brand'
import { withBase } from '@/lib/base-path'
import { PrintButton } from '@/app/_print_button'
import { RECEIVING_SAMPLES, REPORT_TITLE, REQUIREMENT_COLUMNS, reportColumnWidths } from '../_report-layout'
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
  const info: [string, string][] = [
    ['零件名称', s.title],
    ['图纸编号', s.drawingNo],
    ['工单号', s.jobNo],
    ['客户', s.customer],
    ['材料', s.material],
    ['抽检数量', `${s.samples} 件`],
    ['检验员', s.inspector],
    ['检验日期', s.inspectedAt],
  ]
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
            {info.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || '—'}</dd>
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
              <th rowSpan={2} scope="col">序号</th>
              <th colSpan={REQUIREMENT_COLUMNS.length}>检验要求</th>
              <th colSpan={samples.length + 1}>供方检验</th>
              <th colSpan={receiving.length + 1}>收货复检</th>
            </tr>
            <tr>
              {REQUIREMENT_COLUMNS.map(({ label }) => <th key={label} scope="col">{label}</th>)}
              {samples.map((n) => <th key={n} scope="col">{n}</th>)}
              <th scope="col">判定</th>
              {receiving.map((n) => <th key={n} scope="col">{n}</th>)}
              <th scope="col">判定</th>
            </tr>
          </thead>
          <tbody>
            {s.balloons.map((b) => {
              const lim = limits(b)
              const v = rowVerdict(b, s.samples)
              return (
                <tr key={b.n} style={{ breakInside: 'avoid' }}>
                  <td>{b.n}</td>
                  <td>{b.kind}</td>
                  <td>{b.spec}</td>
                  <td className="mono">{b.nominal}</td>
                  <td className="mono">{b.tolUp}</td>
                  <td className="mono">{b.tolDown}</td>
                  <td className="mono">{lim.hi}</td>
                  <td className="mono">{lim.lo}</td>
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
                </tr>
              )
            })}
          </tbody>
        </table>

        {s.appearance.length > 0 && (
          <>
            <table className={`${styles.grid} mt-2`}>
              <thead>
                <tr><th colSpan={5}>外观检验</th></tr>
                <tr>
                  <th style={{ width: 30 }}>序号</th>
                  <th style={{ width: 90 }}>检验项目</th>
                  <th>要求</th>
                  <th style={{ width: 54 }}>结果</th>
                  <th style={{ width: 120 }}>说明</th>
                </tr>
              </thead>
              <tbody>
                {s.appearance.map((a, i) => (
                  <tr key={i} style={{ breakInside: 'avoid' }}>
                    <td>{i + 1}</td>
                    <td>{a.item}</td>
                    <td style={{ textAlign: 'left' }}>{a.req}</td>
                    <td className={a.result === 'NG' ? styles.failed : undefined}>
                      {a.result === 'OK' ? '合格' : a.result === 'NG' ? '不合格' : ''}
                    </td>
                    <td>{a.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <footer className={styles.footer}>
          <div className={styles.summary}>
            <p className="whitespace-pre-wrap"><b>备注</b>　{s.note || '—'}</p>
            <p><b>供方结论</b>　<span className={verdict === '不合格' ? styles.failed : undefined}>{verdict || '—'}</span></p>
          </div>
          <div className={styles.signatures}>
            {['检验员', '审核', '批准', '收货复检'].map((label) => <p key={label}>{label}<span /></p>)}
          </div>
        </footer>
      </article>
    </>
  )
}
