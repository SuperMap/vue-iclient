<template>
  <div ref="indicatorRef" class="sm-component-indicator" :style="containerBgStyle" @click="handleClick">
    <div ref="contentRef" :class="`sm-component-indicator__content sm-component-indicator__content-${mode}`" :style="fitStyle">
      <span
        v-show="showTitleUnit"
        class="sm-component-indicator__title"
        :style="[unit_titleStyle, textColorStyle]"
      >
        {{ titleData }}
      </span>
      <div>
        <span class="sm-component-indicator__num" :style="indicatorStyle">
          <countTo
            v-if="isNumber(indicatorNum)"
            :decimals="calDecimals"
            :startVal="startData"
            :endVal="numData"
            :autoplay="animated"
            :duration="Number(duration) || 1000"
            :separator="filterSeparator"
            :numBackground="numBackground"
            :numSpacing="numSpacing"
            :separatorBackground="separatorBackground"
            :fontSize="parseFloat(fontSize as any) + fontUnit"
          ></countTo>
          {{ isNumber(indicatorNum) ? '' : indicatorNum }}
        </span>
        <span
          v-show="showTitleUnit"
          class="sm-component-indicator__unit"
          :style="[unit_titleStyle, textColorStyle]"
        >
          {{ unitData }}
        </span>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { IndicatorProps, IndicatorEvents } from './types'
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { indicatorPropsDefault } from './types'
import { useLocale, useTimer, useTheme } from '@supermapgis/common/hooks/index.common'
import RestService from '@supermapgis/iclient-components-core/core/utils/RestService'
import CountTo from './count-to.vue'

defineOptions({
  name: 'SmIndicator'
})

const props = withDefaults(defineProps<IndicatorProps>(), indicatorPropsDefault)
const emit = defineEmits<IndicatorEvents>()

const { t } = useLocale()
const { textColorStyle, containerBgStyle, colorPrimary } = useTheme(props)

// 默认关闭：仅显式开启的紧凑指标按真实内容收敛，常规手工配置保持原字号。
const indicatorRef = ref<HTMLElement>()
const contentRef = ref<HTMLElement>()
const contentScale = ref(1)
const fitStyle = computed(() => props.autoFit ? {
  whiteSpace: 'nowrap' as const,
  width: 'max-content',
  flexShrink: 0,
  transform: `scale(${contentScale.value})`,
  transformOrigin: 'center'
} : undefined)
let fitResizeObserver: ResizeObserver | undefined
let fitMutationObserver: MutationObserver | undefined
let fitFrame = 0
const stopAutoFit = () => {
  fitResizeObserver?.disconnect()
  fitMutationObserver?.disconnect()
  fitResizeObserver = undefined
  fitMutationObserver = undefined
  cancelAnimationFrame(fitFrame)
  fitFrame = 0
}
const scheduleAutoFit = () => {
  if (fitFrame) {
    return
  }
  fitFrame = requestAnimationFrame(() => {
    fitFrame = 0
    const host = indicatorRef.value
    const content = contentRef.value
    if (!host || !content || !host.clientWidth || !host.clientHeight) {
      return
    }
    contentScale.value = Math.min(1, host.clientWidth / Math.max(1, content.scrollWidth),
      host.clientHeight / Math.max(1, content.scrollHeight))
  })
}
const updateAutoFit = () => {
  stopAutoFit()
  contentScale.value = 1
  if (!props.autoFit || !indicatorRef.value || !contentRef.value) {
    return
  }
  // 只观察尺寸和文字；不观察 transform 属性，避免缩放自身触发循环。
  fitResizeObserver = new ResizeObserver(scheduleAutoFit)
  fitResizeObserver.observe(indicatorRef.value)
  fitResizeObserver.observe(contentRef.value)
  fitMutationObserver = new MutationObserver(scheduleAutoFit)
  fitMutationObserver.observe(contentRef.value, { childList: true, subtree: true, characterData: true })
  scheduleAutoFit()
}
watch(() => props.autoFit, updateAutoFit, { flush: 'post' })

const titleData = ref(props.title ?? t('indicator.title'))
const unitData = ref(props.unit ?? t('indicator.unit'))
const numData = ref(0)
const startData = ref(0)
const indicatorNum = ref(0)
const indicatorColorData = ref(props.indicatorColor || '')

let fetchProperties: Record<string, any>
let restService: RestService

const unit_titleStyle = computed(() => ({
  // textFontSize 以 Number 下发（setter/描述合同），直接写进 style 会变成
  // 无单位字号（font-size: 10）被浏览器忽略——必须补上单位才能生效；
  // 字符串形式（带单位）原样透传。缺省时回退数值字号的 0.66 倍。
  fontSize:
    (typeof props.textFontSize === 'number'
      ? `${props.textFontSize}${fontUnit.value}`
      : props.textFontSize)
    || parseFloat(props.fontSize as any) * 0.66 + fontUnit.value,
  fontWeight: props.fontWeight
}))

const fontUnit = computed(() => {
  const reg = /\d+(\.\d+)?([a-z]+)/gi
  const fontUnit =
    props.fontSize && isNaN(+props.fontSize) ? (props.fontSize as string).replace(reg, '\$2') : 'px'
  return fontUnit
})

const indicatorStyle = computed(() => {
  let color = indicatorColorData.value
  if (!isNaN(indicatorNum.value) && props.thresholdsStyle) {
    const matchStyle = props.thresholdsStyle.find(item => {
      let status: boolean | undefined
      if (item.min) {
        status = +indicatorNum.value >= +item.min
      }
      if (item.max) {
        status = status === undefined ? true : status
        status = status && +indicatorNum.value <= +item.max
      }
      return status
    })
    if (matchStyle) {
      color = matchStyle.color
    }
  }
  let style: { color: string; fontSize?: string } = { color }
  if (typeof indicatorNum.value === 'string') {
    style.fontSize = parseFloat(props.fontSize as any) + fontUnit.value
  }
  return style
})

const filterSeparator = computed(() => props.separator.replace(/\d+/, ''))

const calDecimals = computed(() => {
  if (props.decimals >= 0) {
    return props.decimals
  }
  if (numData.value.toString().split('.')[1]) {
    return numData.value.toString().split('.')[1].length
  }
  return 0
})

// Methods
const partsOfPropsWatcher = () => {
  const propsFields = ['title', 'unit', 'num', 'titleField', 'unitField', 'numField']
  propsFields.forEach(prop => {
    watch(
      () => props[prop],
      function (next) {
        switch (prop) {
          case 'title':
            titleData.value = next ?? t('indicator.title')
            break
          case 'titleField':
            if (fetchProperties && Object.prototype.hasOwnProperty.call(fetchProperties, next)) {
              titleData.value = fetchProperties[props.titleField]
            } else {
              titleData.value = props.title ?? t('indicator.title')
            }
            break
          case 'unit':
            unitData.value = next ?? t('indicator.unit')
            break
          case 'unitField':
            if (fetchProperties && Object.prototype.hasOwnProperty.call(fetchProperties, next)) {
              unitData.value = fetchProperties[props.unitField]
            } else {
              unitData.value = props.unit ?? t('indicator.unit')
            }
            break
          case 'num':
            changeNumData(next)
            break
          case 'numField':
            if (fetchProperties && Object.prototype.hasOwnProperty.call(fetchProperties, next)) {
              changeNumData(fetchProperties[props.numField])
            } else {
              changeNumData(props.num)
            }
            break
        }
      }
    )
  })
}
const isNumber = str => /^\d+(\.\d*)?$/.test(str)

const timing = () => {
  getData()
}

const fetchData = ({ features }) => {
  if (features && !!features.length) {
    const properties = features[0].properties
    fetchProperties = properties
    unitData.value = Object.prototype.hasOwnProperty.call(properties, props.unitField)
      ? properties[props.unitField]
      : props.unit ?? t('indicator.unit')
    Object.prototype.hasOwnProperty.call(properties, props.numField)
      ? changeNumData(properties[props.numField])
      : changeNumData(props.num)
    titleData.value = Object.prototype.hasOwnProperty.call(properties, props.titleField)
      ? properties[props.titleField]
      : props.title ?? t('indicator.title')
  }
}
const getData = () => {
  getRestService().getData(props.url, {})
}
const changeNumData = newData => {
  const newStartData = props.animated ? +numData.value : +newData
  startData.value = isNaN(newStartData) ? 0 : newStartData
  numData.value = +newData
  indicatorNum.value = newData
}

const getRestService = () => {
  if (!restService) {
    restService = new RestService({ proxy: props.proxy })
    restService.on({ getdatasucceeded: fetchData })
  }
  return restService
}
const handleClick = () => {
  emit('click', indicatorNum.value)
}

// Watchers
watch(
  () => props.url,
  val => {
    if (val) {
      getData()
    } else {
      unitData.value = props.unit ?? t('indicator.unit')
      changeNumData(props.num)
      titleData.value = props.title ?? t('indicator.title')
      fetchProperties = null
    }
  },
  { immediate: true }
)

watch(
  () => props.indicatorColor,
  val => {
    indicatorColorData.value = val
  }
)

watch(
  () => props.proxy,
  () => {
    restService && restService.setProxy(props.proxy)
    if (props.url) {
      getData()
    }
  }
)

watch(indicatorNum, val => {
  emit('indicatorNumChange', val)
})

onMounted(() => {
  indicatorColorData.value = props.indicatorColor || colorPrimary.value
  partsOfPropsWatcher()
  updateAutoFit()
})
onBeforeUnmount(() => {
  stopAutoFit()
  restService?.remove('getdatasucceeded')
})
useTimer(props, { timing })
</script>
