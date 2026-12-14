import type { PropType } from 'vue'
import type { ThemeProps } from '@supermapgis/common/utils/index.common'
import type { ShortEmits } from '@supermapgis/common/utils/vue-types'
import { themeProps } from '@supermapgis/common/utils/index.common'
import { getPropsDefaults } from '@supermapgis/common/utils/vue-types'

export type TimeRangeValue = string | number

export type TimeRangeTextStyle = {
  color?: string;
  fontFamily?: string;
  fontSize?: number | string;
  fontWeight?: string;
  lineHeight?: number | string;
  [key: string]: any;
};

export type TimeRangeHandleStyle = {
  color?: string;
  [key: string]: any;
};

export const timeRangeProps = () => ({
  startValue: {
    type: [String, Number] as PropType<TimeRangeValue>,
    default: 0
  },
  endValue: {
    type: [String, Number] as PropType<TimeRangeValue>,
    default: 1
  },
  data: {
    type: Array as () => TimeRangeValue[],
    default: () => []
  },
  // MapDashboard 的 TimeRangeRender 在渲染前按格式串处理时间轴标签。
  formatter: {
    type: String
  },
  backgroundColor: {
    type: String
  },
  borderColor: {
    type: String
  },
  fillerColor: {
    type: String
  },
  textStyle: {
    type: Object as () => TimeRangeTextStyle,
    default: () => ({})
  },
  handleStyle: {
    type: Object as () => TimeRangeHandleStyle,
    default: () => ({})
  }
})

export interface TimeRangeProps extends ThemeProps {
  startValue?: TimeRangeValue,
  endValue?: TimeRangeValue,
  data?: TimeRangeValue[],
  formatter?: string,
  backgroundColor?: string,
  borderColor?: string,
  fillerColor?: string,
  textStyle?: TimeRangeTextStyle,
  handleStyle?: TimeRangeHandleStyle
}

export const timeRangePropsDefault = getPropsDefaults<TimeRangeProps>(
  Object.assign(themeProps(), timeRangeProps())
)

export interface TimeRangeEmitsMap {
  datazoom: [{ startValue: TimeRangeValue; endValue: TimeRangeValue }]
}

export type TimeRangeEmits = ShortEmits<TimeRangeEmitsMap>

export default timeRangeProps
