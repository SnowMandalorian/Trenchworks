import { inspectPrintGeometry, REPORT_TRIANGLE_LIMIT } from '../geometry/diagnostics/printReport'
import { BED_MM } from '../geometry/profile'

/** Local-file-only worker. No network, settings, or exporter messages. */
self.onmessage = async ({data}: MessageEvent<File>) => {
  try {
    if (!(data instanceof File) || data.size < 84 || data.size > 84 + 50 * REPORT_TRIANGLE_LIMIT) {
      throw new Error('Choose a binary STL within the inspection size limit.')
    }
    const report = inspectPrintGeometry(await data.arrayBuffer(), [BED_MM, BED_MM, BED_MM])
    self.postMessage(report)
  } catch (e) {
    self.postMessage({ok:false, reason:e instanceof Error ? e.message : 'Could not read this file.'})
  }
}
