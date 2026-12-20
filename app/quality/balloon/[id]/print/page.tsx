import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { getBalloonSheet } from '@/lib/balloon-store'
import { PrintButton } from '@/app/_print_button'
import { InspectionColumns, InspectionFooter, InspectionHeading, InspectionTableHead } from '../_inspection-form'
import { formRows } from '../_report-layout'
import styles from './report.module.css'

export const dynamic = 'force-dynamic'

export default async function BalloonReportPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser()
  const { id } = await params
  const sheet = await getBalloonSheet(id)
  if (!sheet) notFound()

  return (
    <>
      <PrintButton />
      <article className={`doc ${styles.report}`}>
        <InspectionHeading sheet={sheet} />
        <table className={styles.grid}>
          <InspectionColumns />
          <InspectionTableHead />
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
                {row.measured.map((value, i) => (
                  <td key={i} className={`${i === 0 ? styles.divider : ''} ${row.failures[i] ? styles.failed : ''}`}>{value}</td>
                ))}
                <td>{row.supplierVpp}</td>
                {row.incoming.map((value, i) => (
                  <td key={i} className={`${i === 0 ? styles.divider : ''} ${row.incomingFailures[i] ? styles.failed : ''}`}>{value}</td>
                ))}
                <td>{row.incomingVpp}</td>
                <td>{row.incomingMethod}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <InspectionFooter sheet={sheet} />
      </article>
    </>
  )
}
