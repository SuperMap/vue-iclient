import { withInstall } from '@supermapgis/common/utils/index.common'
import TimeRange from './time-range.vue'
import type { SFCWithInstall } from '@supermapgis/common/utils/index.common'

export const SmTimeRange: SFCWithInstall<typeof TimeRange> = withInstall(TimeRange)
export default SmTimeRange

export * from './types'
export type { TimeRangeInstance } from './instance'
