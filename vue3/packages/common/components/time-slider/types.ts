import type { ThemeProps } from '@supermapgis/common/utils/index.common'
import type { ShortEmits } from '@supermapgis/common/utils/vue-types'
import { themeProps } from '@supermapgis/common/utils/index.common'
import { getPropsDefaults } from '@supermapgis/common/utils/vue-types'

type Label = {
  formatter?: Function;
  show?: boolean;
};

type lineStyle = {
  height: string;
};
export const timeSliderProps = () => ({
  autoPlay: {
    type: Boolean,
    default: false
  },
  loop: {
    type: Boolean,
    default: true
  },
  playInterval: {
    type: Number,
    default: 1000
  },
  duration: {
    type: Number
  },
  data: {
    type: Array<any>,
    default: () => []
  },
  defaultPostion: {
    type: String,
    default: ''
  },
  formatter: {
    type: [String, Function],
    default: ''
  },
  label: {
    type:  Object as () => Label,
    default: () => ({})
  },
  lineStyle: {
    type: Object as () => lineStyle,
    default: () => ({})
  },
  checkpointStyle: {
    type: Object,
    default: () => ({})
  },
  themeStyle: {
    type: Object,
    default: () => ({})
  }
})

export interface TimeSliderProps extends ThemeProps {
  autoPlay?: boolean,
  loop?: boolean,
  playInterval?: number,
  duration?: number,
  data?: Array<any>,
  defaultPostion?: string,
  formatter?: string | ((timestamp: number) => string),
  label?: Label,
  lineStyle?: lineStyle,
  checkpointStyle?: Object,
  themeStyle?: Object
}

export const timeSliderPropsDefault = getPropsDefaults<TimeSliderProps>(Object.assign(themeProps(), timeSliderProps()))

export interface TimeSliderEmitsMap {
  timeplayerchanged: [object],
  playing: [],
  pause: [],
  end: [],
  timeplayerplaychanged: [boolean]
}

export type TimeSliderEmits = ShortEmits<TimeSliderEmitsMap>

export default timeSliderProps
