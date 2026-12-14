<template>
  <div class="sm-component-time-range" :style="[gisControlBgStyle]">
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
import { computed, ref } from 'vue'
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

const chartOptions = computed(() => {
  const textColor = textColorStyle.value.color
  const headingColor = props.textStyle?.color || textColorHeadingStyle.value.color
  const secondaryColor = getDerivedColorsByTextColor(textColor, 0.45)
  const fallbackFillerColor = colorPrimary.value || getDerivedColorsByTextColor(textColor, 0.3)
  const handleColor = colorGroup.value?.[1] || defaultHandleColor

  return {
    dataZoom: [
      {
        show: true,
        showDetail: true,
        realtime: true,
        type: 'slider',
        startValue: props.startValue,
        endValue: props.endValue,
        left: 0,
        top: 'middle',
        right: 1,
        backgroundColor: props.backgroundColor || gisControlBgStyle.value.backgroundColor,
        borderColor: props.borderColor || secondaryColor,
        fillerColor: props.fillerColor || fallbackFillerColor,
        textStyle: Object.assign(
          {
            fontFamily: 'MicrosoftYaHei',
            fontSize: 12,
            color: headingColor
          },
          props.textStyle || {},
          { color: headingColor }
        ),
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

const onDataZoom = () => {
  const zoom = (chartRef.value as any)?.chart?.getOption?.()?.dataZoom?.[0] || {}
  emit('datazoom', {
    startValue: zoom.startValue ?? props.startValue,
    endValue: zoom.endValue ?? props.endValue
  })
}

defineExpose({
  chartRef
})
</script>
