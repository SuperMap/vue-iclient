import { withInstall } from '@supermapgis/common/utils/index.common'
import TimeLine from './time-line.vue'
import type { SFCWithInstall } from '@supermapgis/common/utils/index.common'

export const SmTimeLine: SFCWithInstall<typeof TimeLine> = withInstall(TimeLine)
export default SmTimeLine

export * from './types'
export type { TimeLineInstance } from './instance'
