import type { RangePickerProps } from 'ant-design-vue/es/date-picker'
import type { Dayjs } from 'dayjs'
import { ConfigProvider, DatePicker } from 'ant-design-vue'
import dayjs from 'dayjs'
import { computed, defineComponent, h, ref, watch, type PropType } from 'vue'

const AntRangePicker = DatePicker.RangePicker

type PickerValue = string | number | Date | Dayjs
type RangeValue = [Dayjs | null, Dayjs | null] | null

const DATE_ONLY_FORMAT = 'YYYY-MM-DD'

// 关闭时间选择时去掉格式里的时间部分：输入框不再显示 00:00:00，
// change 事件返回的日期字符串也只包含日期，真正做到「只能选日期」。
function toDateOnlyFormat(format?: string): string {
  if (!format) {
    return DATE_ONLY_FORMAT
  }
  const datePart = format.split(/[\sT]/)[0]
  return datePart || DATE_ONLY_FORMAT
}

// Vue2 的 SmRangePicker 继承 antd v1 的 RangePicker，并通过 ConfigProvider 使用
// sm-component-calendar 前缀；Vue3 的 antd v4 同样在 ConfigProvider 上设置前缀，
// 保持旧宿主的 sm-component-calendar-picker 类名体系。
function toDayjs(value: PickerValue | null | undefined, format?: string): Dayjs | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  if (dayjs.isDayjs(value)) {
    return value
  }
  if (value instanceof Date) {
    return dayjs(value)
  }
  if (typeof value === 'number') {
    return dayjs(Math.abs(value) < 1e12 ? value * 1000 : value)
  }
  const text = String(value)
  if (/^-?\d+$/.test(text)) {
    const numeric = Number(text)
    return dayjs(Math.abs(numeric) < 1e12 ? numeric * 1000 : numeric)
  }
  const parsed = format ? dayjs(text, format) : dayjs(text)
  return parsed.isValid() ? parsed : null
}

export const SmRangePicker = defineComponent({
  name: 'SmRangePicker',
  inheritAttrs: false,
  props: {
    value: { type: Array as PropType<PickerValue[]>, default: undefined },
    /** 时序数据的可选时间点，未显式设置 value 时取首尾作为初始范围 */
    data: { type: Array as PropType<PickerValue[]>, default: () => [] },
    /** 是否开启时间选择；默认开启，关闭后只能选择日期 */
    showTime: { type: Boolean, default: true },
    format: { type: String, default: undefined },
    valueFormat: { type: String, default: undefined },
    popupStyle: { type: Object as PropType<Record<string, string | number>>, default: undefined }
  },
  emits: ['change', 'update:value'],
  setup(props, { attrs, slots, emit }) {
    const selected = ref<RangeValue>(null)

    // 时间选择关闭时按「仅日期」展示，开启时沿用属性面板配置的完整格式。
    const displayFormat = computed(() =>
      props.showTime ? (props.format || undefined) : toDateOnlyFormat(props.format)
    )

    const resolveValue = (): RangeValue => {
      const parseFormat = props.showTime
        ? (props.valueFormat || props.format)
        : toDateOnlyFormat(props.valueFormat || props.format)
      const explicit = props.value && props.value.length ? props.value : undefined
      if (explicit) {
        const first = toDayjs(explicit[0], parseFormat)
        const last = toDayjs(explicit[explicit.length - 1], parseFormat)
        return [first, last]
      }
      // 时序数据按字段值排序后取最小/最大，和 MapDashboard 用时间字段起止时间的逻辑一致；
      // 不能依赖服务返回要素的顺序，否则起始/结束会显示反或者取到非法值。
      const times = (Array.isArray(props.data) ? props.data : [])
        .map(value => toDayjs(value, parseFormat))
        .filter((value): value is Dayjs => Boolean(value && value.isValid()))
        .sort((left, right) => left.valueOf() - right.valueOf())
      return times.length ? [times[0], times[times.length - 1]] : null
    }
    // Canvas selection reevaluates bindings and creates new arrays with the same dates.
    // Only a change to the resolved timestamps should replace the user's current range.
    watch(resolveValue, (range, previous) => {
      if (
        range?.[0]?.valueOf() !== previous?.[0]?.valueOf() ||
        range?.[1]?.valueOf() !== previous?.[1]?.valueOf()
      ) {
        selected.value = range
      }
    }, { immediate: true })

    const onChange = (dates: RangeValue, dateStrings: [string, string]) => {
      selected.value = dates
      emit('change', dates, dateStrings)
      emit('update:value', dateStrings)
    }

    const popupStyle = computed(() => {
      const style = props.popupStyle
      if (!style) {
        return undefined
      }
      return {
        ...(style.fontFamily ? { fontFamily: String(style.fontFamily) } : {}),
        ...(style.fontSize ? { fontSize: `${style.fontSize}px` } : {}),
        ...(style.color ? { color: String(style.color) } : {})
      }
    })

    return () =>
      h(
        ConfigProvider,
        { prefixCls: 'sm-component-calendar' },
        {
          default: () =>
            h(AntRangePicker, {
              ...attrs,
              showTime: props.showTime,
              value: selected.value,
              format: displayFormat.value,
              popupStyle: popupStyle.value,
              onChange
            } as RangePickerProps,
            slots)
        }
      )
  }
})

export default SmRangePicker
