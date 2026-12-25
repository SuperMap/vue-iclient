<template>
  <div class="sm-component-time-line" :style="[gisControlBgStyle]">
    <v-chart
      ref="chartRef"
      :option="chartOptions"
      :autoresize="true"
      :style="{ width: '100%', height: '100%' }"
      @timelinechanged="onTimelineChanged"
      @timelineplaychanged="onTimelinePlayChanged"
    />
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import VChart from 'vue-echarts'
import dayjs from 'dayjs'
import { useTheme } from '@supermapgis/common/hooks/index.common'
import { getDerivedColorsByTextColor } from '@supermapgis/iclient-components-core/core/utils/util'
import type { TimeLineDataItem, TimeLineEmits, TimeLineProps } from './types'
import { timeLinePropsDefault } from './types'

const name = 'SmTimeLine'
defineOptions({
  name
})

const props = withDefaults(defineProps<TimeLineProps>(), timeLinePropsDefault)
const emit = defineEmits(['timelinechanged', 'timelineplaychanged']) as unknown as TimeLineEmits
const { textColorStyle, gisControlBgStyle, colorPrimary } = useTheme(props)

const chartRef = ref<any>(null)
const playState = ref(false)
let timer: ReturnType<typeof setInterval> | null = null

// 与 Vue2 保持一致的默认取色，宿主可通过 props 覆盖。
const hoverColor = '#e5666f'
const tooltipColor = 'rgba(255, 255, 255, 0.85)'
const tooltipBackground = '#535353'
const shadowColor = 'rgba(0, 0, 0, 0.35)'
const avatarBackground = '#fff'
// MapDashboard 使用 ECharts 4：普通时间点 10px、当前时间点 13px，播放时当前点明显放大。
// ECharts 6 把普通点默认值改成 12px，itemStyle.itemSize 也不再参与绘制，
// 因此显式固定两种尺寸，避免关联数据后的时间轴与 MD 观感不一致。
const timelineSymbolSize = 10
const checkpointSymbolSize = 13

const controlIcons = {
  prevIcon:
    'M16.9695,5.115 L16.9695,3.306 C16.9692323,3.23442582 16.9282399,3.16924789 16.8638436,3.13800611 C16.7994472,3.10676433 16.7228823,3.11490949 16.6665,3.159 L6.1005,11.409 C5.91865188,11.5505304 5.81230143,11.7680665 5.81230143,11.9985 C5.81230143,12.2289335 5.91865188,12.4464696 6.1005,12.588 L16.6665,20.841 C16.7228012,20.8856152 16.7997611,20.8938213 16.864204,20.8620808 C16.9286469,20.8303403 16.9690514,20.7643278 16.968,20.6925 L16.968,18.882 C16.9677279,18.7669965 16.9153205,18.6583202 16.8255,18.5865 L8.388,12 L16.8255,5.412 C16.9153205,5.34017977 16.9677279,5.23150348 16.968,5.1165 L16.9695,5.115 Z',
  nextIcon:
    'M172.373333 120.32V17.408A10.638222 10.638222 0 0 1 189.667556 9.045333L790.755556 478.378667a42.496 42.496 0 0 1 0 67.072L189.610667 1014.954667a10.581333 10.581333 0 0 1-17.180445-8.476445v-102.968889a21.617778 21.617778 0 0 1 8.078222-16.782222L660.593778 512 180.565333 137.216a21.617778 21.617778 0 0 1-8.078222-16.782222L172.373333 120.32z',
  stopIcon:
    'M10.0875,7.983 C9.66,7.983 9.312,8.2815 9.312,8.652 L9.312,15.348 C9.312,15.717 9.6585,16.017 10.0875,16.017 C10.515,16.017 10.8615,15.717 10.8615,15.348 L10.8615,8.652 C10.8615,8.2815 10.5135,7.983 10.0875,7.983 Z M13.9365,7.983 C13.509,7.983 13.1625,8.2815 13.1625,8.652 L13.1625,15.348 C13.1625,15.717 13.5075,16.017 13.9365,16.017 C14.3655,16.017 14.712,15.717 14.712,15.348 L14.712,8.652 C14.712,8.2815 14.364,7.983 13.9365,7.983 Z M12.012,1.5465 C6.2475,1.5465 1.5585,6.2355 1.5585,12 C1.5585,17.7645 6.2475,22.4535 12.012,22.4535 C17.7765,22.4535 22.4655,17.7645 22.4655,12 C22.4655,6.2355 17.7765,1.5465 12.012,1.5465 Z M12.012,20.9535 C7.0755,20.9535 3.0585,16.9365 3.0585,12 C3.0585,7.0635 7.0755,3.0465 12.012,3.0465 C16.9485,3.0465 20.9655,7.0635 20.9655,12 C20.9655,16.9365 16.9485,20.9535 12.012,20.9535 Z',
  playIcon:
    'M12.657,1.6635 C6.8925,1.6635 2.2035,6.3525 2.2035,12.117 C2.2035,17.8815 6.8925,22.5705 12.657,22.5705 C18.4215,22.5705 23.1105,17.8815 23.1105,12.117 C23.1105,6.3525 18.4215,1.6635 12.657,1.6635 Z M12.657,21.0705 C7.7205,21.0705 3.7035,17.0535 3.7035,12.117 C3.7035,7.1805 7.7205,3.1635 12.657,3.1635 C17.5935,3.1635 21.6105,7.1805 21.6105,12.117 C21.6105,17.0535 17.5935,21.0705 12.657,21.0705 Z M9.777,15.09 C9.777,15.915 10.362,16.2525 11.076,15.84 L16.2225,12.8685 C16.938,12.456 16.938,11.781 16.2225,11.3685 L11.076,8.3955 C10.3605,7.983 9.777,8.3205 9.777,9.1455 L9.777,15.09 Z'
}

// 时间值按秒级时间戳解析；日期字符串按原值解析。格式无效时保留原值，避免显示空白。
const toDate = (value: unknown) => {
  if (typeof value === 'number') {
    return dayjs(value * 1000)
  }
  const text = String(value ?? '').trim()
  if (text && /^\d+$/.test(text)) {
    return dayjs(Number(text) * 1000)
  }
  return dayjs(text)
}

const formatTimelineValue = (value: unknown, index: number) => {
  const item = props.data?.[index] as TimeLineDataItem
  if (item && typeof item === 'object' && item.label !== undefined) {
    return item.label
  }
  const raw = value ?? (item && typeof item === 'object' ? item.value : item)
  const pattern = props.formatter
  if (!pattern || pattern === 'auto') {
    return raw === undefined || raw === null ? '' : String(raw)
  }
  const date = toDate(raw)
  return date.isValid() ? date.format(pattern) : String(raw ?? '')
}

// 组件内部固化标签格式化链路：宿主标签回调优先，其次对象数据的 label，最后按格式串输出。
const labelFormatter = (value: unknown, index: number) => {
  const hostFormatter = props.label?.formatter
  if (typeof hostFormatter === 'function') {
    return hostFormatter(value, index)
  }
  return formatTimelineValue(value, index)
}

const textColor = computed(() => props.textColor || textColorStyle.value.color)

const timelineData = computed(() =>
  (props.data || []).map(item => {
    if (item && typeof item === 'object') {
      // ECharts 6 会把 data 项的 label 当成标签配置解析，字符串标签只作展示文案与提示框内容。
      const { label, ...rest } = item as Record<string, any>
      const echartsItem: Record<string, any> = { ...rest }
      if (echartsItem.tooltip === undefined && label !== undefined) {
        echartsItem.tooltip = { formatter: () => String(label) }
      }
      return echartsItem
    }
    return item
  })
)

const chartOptions = computed(() => {
  const primaryColor = colorPrimary.value
  const labelColor = props.label?.color || textColor.value
  const railColor = props.lineStyle?.color || getDerivedColorsByTextColor(textColor.value, 0.45)
  const inputCheckpointStyle = (props.checkpointStyle || {}) as Record<string, any>
  const inputItemStyle = (props.itemStyle || {}) as Record<string, any>
  const inputControlStyle = (props.controlStyle || {}) as Record<string, any>
  const inputEmphasis = (props.emphasis || {}) as Record<string, any>

  // 清空局部颜色时回退到主题取色，避免空字符串让 ECharts 沿用上一次绘制样式。
  const timelineLabel = {
    ...(props.label || {}),
    color: labelColor,
    fontSize: props.label?.fontSize ?? 12,
    position: props.label?.position ?? 15,
    formatter: labelFormatter
  }

  const checkpointStyle = {
    ...inputCheckpointStyle,
    color: inputCheckpointStyle.color || primaryColor,
    borderColor: inputCheckpointStyle.borderColor || textColor.value || avatarBackground,
    borderWidth: inputCheckpointStyle.borderWidth ?? 2,
    symbolSize: inputCheckpointStyle.symbolSize ?? checkpointSymbolSize,
    // 与 ECharts 4 的默认动画一致，当前点沿轨道移动到下一时间点时平滑放大。
    animation: inputCheckpointStyle.animation ?? true,
    animationDuration: inputCheckpointStyle.animationDuration ?? 300,
    animationEasing: inputCheckpointStyle.animationEasing ?? 'quinticInOut'
  }

  const itemStyle = {
    ...inputItemStyle,
    itemSize: inputItemStyle.itemSize ?? timelineSymbolSize,
    // 与 Vue2 的 emptyCircle 一致：圆点用不透明的底色填充 + 主色描边。
    // 填充不能取主题文字色（带 0.65 透明度），否则轨道线会透进圆点，
    // 看起来像每个时间点被一条横线贯穿。
    color: inputItemStyle.color || avatarBackground,
    borderColor: inputItemStyle.borderColor || checkpointStyle.color || primaryColor,
    borderWidth: inputItemStyle.borderWidth ?? 2
  }

  const lineStyle = {
    ...(props.lineStyle || {}),
    color: railColor
  }

  // ECharts 6 把当前点之前的圆点、轨道和标签切到 progress 态（默认实心蓝），
  // 与 MD 的 ECharts 4 观感不同：点一密就连成蓝带。显式沿用普通态样式，
  // 只让 checkpointStyle 的当前点放大高亮。
  const progress = {
    lineStyle,
    itemStyle,
    label: timelineLabel
  }

  const controlStyle = {
    ...controlIcons,
    ...inputControlStyle,
    itemSize: inputControlStyle.itemSize ?? 19,
    itemGap: inputControlStyle.itemGap ?? 10,
    color: inputControlStyle.color || primaryColor,
    borderColor: inputControlStyle.borderColor || primaryColor,
    borderWidth: inputControlStyle.borderWidth ?? 0,
    opacity: inputControlStyle.opacity ?? 1,
    shadowBlur: inputControlStyle.shadowBlur ?? 0
  }

  const emphasis = {
    ...inputEmphasis,
    label: {
      ...timelineLabel,
      color: hoverColor,
      ...(inputEmphasis.label || {})
    },
    itemStyle: {
      ...itemStyle,
      color: itemStyle.borderColor,
      borderColor: itemStyle.color,
      ...(inputEmphasis.itemStyle || {})
    },
    controlStyle: {
      ...controlStyle,
      ...(inputEmphasis.controlStyle || {})
    }
  }

  return {
    baseOption: {
      timeline: {
        axisType: 'category',
        // ECharts 6 默认 12px 让当前点（13px）几乎看不出放大，按 MD 的 10px 画出密集圆点。
        symbol: 'circle',
        symbolSize: timelineSymbolSize,
        autoPlay: props.autoPlay,
        loop: props.loop,
        playInterval: props.playInterval,
        data: timelineData.value,
        currentIndex: props.currentIndex,
        label: timelineLabel,
        lineStyle,
        itemStyle,
        progress,
        controlStyle,
        checkpointStyle,
        emphasis,
        padding: 0,
        left: props.left,
        right: props.right,
        top: props.top,
        bottom: props.bottom
      },
      tooltip: {
        appendToBody: true,
        position: (point: number[], params: any, dom: any, rect: any, size: any) => [
          point[0] - size.contentSize[0] / 2,
          point[1] - size.contentSize[1] - 16
        ],
        backgroundColor: tooltipBackground,
        textStyle: {
          color: tooltipColor,
          fontFamily: 'MicrosoftYaHei',
          fontSize: 14
        },
        padding: [6, 8],
        extraCssText: `0px 2px 7px 0px ${shadowColor}`
      }
    }
  }
})

const setPlayState = (status: boolean) => {
  const echarts = (chartRef.value as any)?.chart
  echarts?.dispatchAction({
    type: 'timelinePlayChange',
    playState: status
  })
}

// 宿主在地图时序加载未完成时保持暂停，按播放间隔轮询，加载完成后恢复播放。
const nextStep = () => {
  if (timer) {
    clearInterval(timer)
  }
  const previousPlayState = playState.value
  setPlayState(false)
  timer = setInterval(() => {
    if (props.nextEnable) {
      clearInterval(timer as ReturnType<typeof setInterval>)
      timer = null
      if (previousPlayState) {
        setTimeout(() => {
          setPlayState(true)
        }, Number(props.playInterval))
      }
    }
  }, 100)
}

const onTimelineChanged = (params: Record<string, any>) => {
  if (typeof props.nextEnable === 'boolean') {
    nextStep()
  }
  emit('timelinechanged', params)
}

const onTimelinePlayChanged = (params: Record<string, any>) => {
  playState.value = Boolean(params?.playState)
  emit('timelineplaychanged', params)
}

let initialSelectionEmitted = false
const emitInitialSelection = () => {
  if (initialSelectionEmitted || !props.data.length) {
    return
  }
  initialSelectionEmitted = true
  emit('timelinechanged', { currentIndex: props.currentIndex })
}

onMounted(async () => {
  await nextTick()
  emitInitialSelection()
})

watch(
  () => props.data?.length ?? 0,
  async (length, previousLength) => {
    if (previousLength === 0 && length > 0) {
      await nextTick()
      emitInitialSelection()
    }
  },
  { flush: 'post' }
)

onBeforeUnmount(() => {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
})

defineExpose({
  setPlayState,
  nextStep,
  chartRef
})
</script>
