import type { PropType } from 'vue'
import type { ThemeProps } from '@supermapgis/common/utils/index.common'
import type { ShortEmits } from '@supermapgis/common/utils/vue-types'
import { themeProps } from '@supermapgis/common/utils/index.common'
import { getPropsDefaults } from '@supermapgis/common/utils/vue-types'

// 单个时间点：直接给时间值，或给出标签与取值（MapDashboard 自定义数据形态）。
// label 仅作轴标签与提示框文案，不会作为 ECharts data 项的 label 配置透传。
export type TimeLineDataItem =
  | string
  | number
  | {
      label?: string;
      value?: string | number;
      tooltip?: Record<string, any>;
      [key: string]: any;
    };

type TimeLineLabel = {
  formatter?: Function;
  color?: string;
  fontSize?: number | string;
  fontWeight?: string;
  fontFamily?: string;
  lineHeight?: number | string;
  position?: number | string;
  interval?: string | number;
  backgroundColor?: string;
  [key: string]: any;
};

type TimeLineAxisStyle = {
  color?: string;
  width?: number;
  type?: 'solid' | 'dashed' | 'dotted';
  [key: string]: any;
};

type TimeLineCheckpointStyle = {
  color?: string;
  borderColor?: string;
  borderWidth?: number;
  symbolSize?: number;
  [key: string]: any;
};

type TimeLineControlStyle = {
  show?: boolean;
  color?: string;
  borderColor?: string;
  itemSize?: number;
  itemGap?: number;
  [key: string]: any;
};

export const timeLineProps = () => ({
  autoPlay: {
    type: Boolean,
    default: false
  },
  // 与 ECharts 时间轴一致，默认循环播放；MapDashboard 面板未开放该字段。
  loop: {
    type: Boolean,
    default: true
  },
  playInterval: {
    type: Number,
    default: 3000
  },
  currentIndex: {
    type: Number,
    default: 0
  },
  left: {
    type: [String, Number],
    default: 'auto'
  },
  right: {
    type: [String, Number],
    default: 'auto'
  },
  top: {
    type: [String, Number],
    default: 'auto'
  },
  bottom: {
    type: [String, Number],
    default: 'auto'
  },
  data: {
    type: Array as () => TimeLineDataItem[],
    default: () => []
  },
  // MapDashboard 保存的是时间格式字符串；label.formatter 回调仍按 Vue2 契约生效。
  formatter: {
    type: String
  },
  label: {
    type: Object as () => TimeLineLabel,
    default: () => ({})
  },
  lineStyle: {
    type: Object as () => TimeLineAxisStyle,
    default: () => ({})
  },
  itemStyle: {
    type: Object,
    default: () => ({})
  },
  // 默认与 Vue2 一致，保留 label 分组，便于宿主按需覆盖悬浮态标签。
  emphasis: {
    type: Object,
    default: () => ({ label: {} })
  },
  checkpointStyle: {
    type: Object as () => TimeLineCheckpointStyle,
    default: () => ({})
  },
  controlStyle: {
    type: Object as () => TimeLineControlStyle,
    default: () => ({})
  },
  // 宿主在地图时序加载未完成时置位，组件据此暂停播放并轮询恢复。
  // 默认 null 保留 Vue2 的「未指定」语义，Boolean 默认值会隐式变成 false 并触发暂停链路。
  nextEnable: {
    type: Boolean as PropType<boolean | null>,
    default: null
  }
})

export interface TimeLineProps extends ThemeProps {
  autoPlay?: boolean,
  loop?: boolean,
  playInterval?: number,
  currentIndex?: number,
  left?: string | number,
  right?: string | number,
  top?: string | number,
  bottom?: string | number,
  data?: TimeLineDataItem[],
  formatter?: string,
  label?: TimeLineLabel,
  lineStyle?: TimeLineAxisStyle,
  itemStyle?: Object,
  emphasis?: Object,
  checkpointStyle?: TimeLineCheckpointStyle,
  controlStyle?: TimeLineControlStyle,
  nextEnable?: boolean | null
}

export const timeLinePropsDefault = getPropsDefaults<TimeLineProps>(Object.assign(themeProps(), timeLineProps()))

export interface TimeLineEmitsMap {
  timelinechanged: [object],
  timelineplaychanged: [object]
}

export type TimeLineEmits = ShortEmits<TimeLineEmitsMap>

export default timeLineProps
