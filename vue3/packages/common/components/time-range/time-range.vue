<template>
  <div ref="containerRef" class="sm-component-time-range" :style="[gisControlBgStyle]">
    <v-chart
      ref="chartRef"
      :option="chartOptions"
      :autoresize="true"
      :style="{ width: '100%', height: '100%' }"
      @datazoom="onDataZoom"
    />
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import VChart from 'vue-echarts'
import dayjs from 'dayjs'
import { useTheme } from '@supermapgis/common/hooks/index.common'
import { getDerivedColorsByTextColor } from '@supermapgis/iclient-components-core/core/utils/util'
import type { TimeRangeEmits, TimeRangeProps, TimeRangeValue } from './types'
import { timeRangePropsDefault } from './types'

defineOptions({
  name: 'SmTimeRange'
})

const props = withDefaults(defineProps<TimeRangeProps>(), timeRangePropsDefault)
const emit = defineEmits(['datazoom']) as unknown as TimeRangeEmits
const { textColorStyle, textColorHeadingStyle, gisControlBgStyle, colorPrimary, colorGroup } = useTheme(props)

const chartRef = ref<any>(null)

// Vue2 在主题中保留的取色，未显式设置时仍由宿主主题决定。
const defaultHandleColor = '#d9d9d9'

// dataZoom 的标签显示在滑轨外侧，留白随标签和容器大小变化。
const containerRef = ref<HTMLElement | null>(null)
const containerWidth = ref(600)
let resizeObserver: ResizeObserver | undefined

const toDate = (value: TimeRangeValue) => {
  if (typeof value === 'number') {
    return dayjs(value < 1e12 ? value * 1000 : value)
  }
  const text = String(value ?? '').replace('\n', ' ').trim()
  if (/^\d+$/.test(text)) {
    return toDate(Number(text))
  }
  return dayjs(text)
}

// MapDashboard 的 TimeRangeRender 先按格式串输出，再把日期与时间之间的空格换成换行。
const formatTime = (value: TimeRangeValue) => {
  const text = String(value ?? '')
  const pattern = props.formatter
  let label = text
  if (pattern && pattern !== 'auto') {
    const date = toDate(value)
    label = date.isValid() ? date.format(pattern) : text
  }
  return label.replace(' ', '\n')
}


const labelLayout = computed(() => {
  const fontSize = Math.max(1, parseFloat(String(props.textStyle?.fontSize)) || 12)
  // 无数据时也按默认格式预留空间，避免关联数据前后滑轨长度变化太大。
  const labels = props.data?.length
    ? props.data.map(formatTime)
    : [formatTime('2020-12-31 23:59:59')]
  const longestLine = labels.reduce((max, label) => {
    return Math.max(max, ...label.split('\n').map(line =>
      Array.from(line).reduce((width, character) => width + (/^[0-9]$/.test(character) ? 0.62 : /^[.:/-]$/.test(character) ? 0.35 : 1), 0)
    ))
  }, 1)
  const maxMargin = Math.max(0, (containerWidth.value - 48) / 2)
  const fittedFontSize = Math.max(1, Math.min(fontSize, (maxMargin - 10) / longestLine))
  return {
    fontSize: fittedFontSize,
    margin: Math.min(maxMargin, Math.ceil(longestLine * fittedFontSize + 10))
  }
})

onMounted(() => {
  if (!containerRef.value) return
  containerWidth.value = containerRef.value.clientWidth || containerWidth.value
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width
      if (width) containerWidth.value = width
    })
    resizeObserver.observe(containerRef.value)
  }
})

onBeforeUnmount(() => resizeObserver?.disconnect())
const chartOptions = computed(() => {
  const textColor = textColorStyle.value.color
  const headingColor = props.textStyle?.color || textColorHeadingStyle.value.color
  const secondaryColor = getDerivedColorsByTextColor(textColor, 0.45)
  const fallbackFillerColor = colorPrimary.value || getDerivedColorsByTextColor(textColor, 0.3)
  const handleColor = colorGroup.value?.[1] || defaultHandleColor

  // ECharts 6 会把 textStyle.lineHeight 计入 dataZoom 手柄标签（detail label）的行距，
  // 而 Vue2/ECharts 4.9 的 detail 标签不吃该值。BuilderX 属性面板默认 lineHeight: 56，
  // 叠加 formatTime 的“日期\n时间”两行后，会把标签撑到容器上下边缘之外，
  // hover 手柄时起始/终止时间看起来完全不显示。传给 ECharts 前剔除，保留面板设置本身。
  const zoomTextStyle = Object.assign(
    {
      fontFamily: 'MicrosoftYaHei',
      fontSize: 12,
      color: headingColor
    },
    props.textStyle || {},
    { color: headingColor, fontSize: labelLayout.value.fontSize }
  )
  delete zoomTextStyle.lineHeight

  return {
    dataZoom: [
      {
        show: true,
        showDetail: true,
        realtime: true,
        type: 'slider',
        startValue: props.startValue,
        endValue: props.endValue,
        left: labelLayout.value.margin,
        top: 'middle',
        right: labelLayout.value.margin,
        backgroundColor: props.backgroundColor || gisControlBgStyle.value.backgroundColor,
        borderColor: props.borderColor || secondaryColor,
        fillerColor: props.fillerColor || fallbackFillerColor,
        textStyle: zoomTextStyle,
        // ECharts 6 起手柄标签的显隐由 handleLabel / emphasis.handleLabel 控制，
        // showDetail 只负责文本内容；显式声明 hover 时显示，避免受版本默认值或主题影响。
        emphasis: { handleLabel: { show: true } },
        handleStyle: Object.assign({ color: handleColor }, props.handleStyle || {})
      }
    ],
    xAxis: [
      {
        show: false,
        type: 'category',
        boundaryGap: false,
        axisLine: { onZero: false },
        data: (props.data || []).map(formatTime)
      }
    ],
    yAxis: [
      {
        show: false
      }
    ],
    series: []
  }
})

let initialDataZoomEmitted = false

const onDataZoom = () => {
  if (props.data?.length) {
    initialDataZoomEmitted = true
  }
  const zoom = (chartRef.value as any)?.chart?.getOption?.()?.dataZoom?.[0] || {}
  emit('datazoom', {
    startValue: zoom.startValue ?? props.startValue,
    endValue: zoom.endValue ?? props.endValue
  })
}

const emitInitialDataZoom = () => {
  if (initialDataZoomEmitted || !props.data?.length) {
    return
  }
  initialDataZoomEmitted = true
  onDataZoom()
}

onMounted(async () => {
  await nextTick()
  emitInitialDataZoom()
})

watch(
  () => props.data?.length ?? 0,
  async (length, previousLength) => {
    if (previousLength === 0 && length > 0) {
      await nextTick()
      emitInitialDataZoom()
    }
  },
  { flush: 'post' }
)

defineExpose({
  chartRef
})
</script>
