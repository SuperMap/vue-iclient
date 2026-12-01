<script setup lang="ts">
import type { Map } from 'mapbox-gl'
import type { WebMapProps, WebMapEvents, MapEventHandler } from './types'
import WebMapViewModel from '@supermapgis/iclient-components-core/mapboxgl/src/WebMapViewModel'
import mapEvent from '@supermapgis/iclient-components-core/core/types/map-event'
import MapEvents, { MAP_EVENT_NAMES } from '@supermapgis/iclient-components-core/mapboxgl/src/utils/MapEvents'
import { useVmProps, useLocale, useEventListeners } from '@supermapgis/common/hooks/index.common'
import { addListener, removeListener } from 'resize-detector'
import { debounce, pick } from 'lodash-es'
import { onBeforeUnmount, onMounted, ref, watch, computed, useTemplateRef, getCurrentInstance } from 'vue'
import { message } from 'ant-design-vue'
import SmSpin from '@supermapgis/common/components/spin/Spin'
import { webMapPropsDefault } from './types'
import SmZoom from '@supermapgis/mapboxgl/components/zoom/zoom.vue'
import SmResetView from '@supermapgis/mapboxgl/components/reset-view/reset-view.vue'
import SmCompass from '@supermapgis/mapboxgl/components/compass/compass.vue'
import SmCoordinateConversion from '@supermapgis/mapboxgl/components/coordinate-conversion/coordinate-conversion.vue'
import SmDraw from '@supermapgis/mapboxgl/components/draw/draw.vue'
import SmIdentify from '@supermapgis/mapboxgl/components/identify/identify.vue'
import SmPan from '@supermapgis/mapboxgl/components/pan/pan.vue'
import SmLayerList from '@supermapgis/mapboxgl/components/layer-list/layer-list.vue'
import SmMeasure from '@supermapgis/mapboxgl/components/measure/measure.vue'
import SmQuery from '@supermapgis/mapboxgl/components/query/query.vue'
import SmSearch from '@supermapgis/mapboxgl/components/search/search.vue'
import SmScale from '@supermapgis/mapboxgl/components/scale/scale.vue'
import SmMiniMap from '@supermapgis/mapboxgl/components/mini-map/mini-map.vue'
import SmAttributePopup from '@supermapgis/mapboxgl/components/attribute-popup/attribute-popup.vue'
import SmLegend from '@supermapgis/mapboxgl/components/legend/legend.vue'
import SmBaseLayerSwitcher from '@supermapgis/mapboxgl/components/base-layer-switcher/base-layer-switcher.vue'
import SmDataEditor from '@supermapgis/mapboxgl/components/data-editor/data-editor.vue'

const viewModelProps = [
  'mapId',
  'serverUrl',
  'mapOptions.center',
  'mapOptions.zoom',
  'mapOptions.crs',
  'mapOptions.style',
  'mapOptions.minZoom',
  'mapOptions.maxZoom',
  'mapOptions.maxBounds',
  'mapOptions.renderWorldCopies',
  'mapOptions.bearing',
  'mapOptions.pitch',
  'mapOptions.rasterTileSize',
  'withCredentials',
  'proxy'
]

defineOptions({
  name: 'SmWebMap'
})

const props = withDefaults(defineProps<WebMapProps>(), webMapPropsDefault)

const emit = defineEmits</* @vue-ignore */WebMapEvents>()

const el = useTemplateRef('el')
const spinning = ref(props.defaultLoading)
const errorTipId = getCurrentInstance()!.uid

const componentMap: Record<string, any> = {
  SmZoom,
  SmResetView,
  SmCompass,
  SmCoordinateConversion,
  SmDraw,
  SmIdentify,
  SmPan,
  SmLayerList,
  SmMeasure,
  SmQuery,
  SmSearch,
  SmScale,
  SmMiniMap,
  SmAttributePopup,
  SmLegend,
  SmBaseLayerSwitcher,
  SmDataEditor
};

const controlComponents = computed(() => {
  const controls = []
  for (let key in props) {
    if (key.includes('Control') && props[key].show) {
      const controlName = key.replace('Control', '')
      const firstLetter = controlName[0]
      controls.push({
        name: `Sm${controlName.replace(firstLetter, firstLetter.toUpperCase())}`,
        props: props[key]
      })
    }
  }
  return controls
})

let viewModel: InstanceType<typeof WebMapViewModel>
let __resizeHandler: () => void
let isUnmounting = false
let viewModelEventHandlers: Record<string, (e?: any) => void> | undefined
let mapWithErrorListener: Map | undefined

const { t } = useLocale()
const { setViewModel } = useVmProps(props, viewModelProps)
const { eventListenerNames } = useEventListeners()

const resize = () => {
  if (viewModel && viewModel.resize) {
    viewModel.resize(props.keepBounds)
  }
}

const syncLayerStyleToViewModel = (layerStyle: Record<string, any> | undefined) => {
  if (viewModel) {
    viewModel.options.layerStyle = layerStyle || {}
  }
}

const initializeWebMap = () => {
  isUnmounting = false
  viewModel = new WebMapViewModel(
    props.mapId,
    pick(props, [
      'target',
      'serverUrl',
      'accessToken',
      'accessKey',
      'tiandituKey',
      'googleMapsLanguage',
      'bingMapsKey',
      'googleMapsAPIKey',
      'withCredentials',
      'excludePortalProxyUrl',
      'isSuperMapOnline',
      'proxy',
      'mapOptions',
      'layerStyle',
      'iportalServiceProxyUrlPrefix',
      'tileTransformRequest'
    ]),
    props.mapOptions
  )
  syncLayerStyleToViewModel(props.layerStyle)
  setViewModel(viewModel)
}

const registerEvents = () => {
  viewModelEventHandlers = {
    mapinitialized: e => bindMapError(e.map),
    addlayerssucceeded: e => {
      if (isUnmounting) {
        return
      }
      spinning.value = false
      bindMapError(e.map)
      mapEvent.setMap(props.target, e.map, viewModel)
      e.map.resize()
      // 绑定map event
      bindMapEvents(e.map)
      /**
       * @event load
       * @desc webmap 加载完成之后触发。
       * @property {mapboxgl.Map} map - MapBoxGL Map 对象。
       */
      emit('load', { map: e.map })
    },
    mapcreatefailed: e => {
      if (isUnmounting) {
        return
      }
      /**
       * @event getMapFailed
       * @desc 获取 WebMap 地图信息失败。
       * @property {Object} error - 失败原因。
       */
      emit('getMapFailed', { error: e.error })
      notifyErrorTip({ e, defaultTip: 'mapCreatedFailed' })
      spinning.value = false
    },
    layercreatefailed: e => {
      if (isUnmounting) {
        return
      }
      /**
       * @event getLayerDatasourceFailed
       * @desc 获取图层数据失败。
       * @property {Object} error - 失败原因。
       * @property {Object} layer - 图层信息。
       * @property {mapboxgl.Map} map - MapBoxGL Map 对象。
       */
      emit('getLayerDatasourceFailed', { error: e.error, layer: e.layer, map: e.map })
      if (e.error === 'SAMPLE DATA is not supported') {
        notifyErrorTip({ defaultTip: 'sampleDataNotSupport', showErrorMsg: false })
      } else if (e.error_code === 'DRILL_LAYERS_NOT_SUPPORTED') {
        notifyErrorTip({ defaultTip: 'drillLayersNotSupport', showErrorMsg: false })
      } else {
        notifyErrorTip({ e, defaultTip: 'getLayerInfoFailed' })
      }
      // ZXY_TILE与底图的分辨率、原点不匹配。
    },
    xyztilelayernotsupport: e => {
      notifyErrorTip({
        defaultTip: t(`webmap.xyztilelayernotsupport`, { title: e.layer.name }),
        showErrorMsg: false
      })
    },
    baidumapnotsupport: () => {
      if (isUnmounting) {
        return
      }
      notifyErrorTip({ defaultTip: 'baiduMapNotSupport', showErrorMsg: false })
    },
    layerorsourcenameduplicated: () => {
      if (isUnmounting) {
        return
      }
      notifyErrorTip({ defaultTip: 'layerorsourcenameduplicated', showErrorMsg: false })
    },
    mapbeforeremove: () => {
      if (isUnmounting) {
        return
      }
      unbindMapError()
      mapEvent.deleteMap(props.target)
    }
  }
  viewModel.on(viewModelEventHandlers)
  if (props.autoresize) {
    __resizeHandler = debounce(
      () => {
        resize()
      },
      100,
      { leading: true }
    )
    addListener(el.value, __resizeHandler)
  }
}

const bindMapEvents = (map: Map) => {
  const mapEvents = new MapEvents(eventListenerNames)
  const builtInEvents = MAP_EVENT_NAMES.reduce(
    (listeners, eventName) => {
      listeners[eventName] = ({ mapParams }: { mapParams: MapEventHandler }) => {
        // @ts-ignore
        emit(eventName, mapParams)
      }
      return listeners
    },
    {} as Record<string, (params: { mapParams: MapEventHandler }) => void>
  )
  mapEvents.on(builtInEvents)
  // @ts-ignore
  mapEvents.bindMapEvents(map)
}

const notifyErrorTip = ({
  e,
  defaultTip,
  showErrorMsg = true
}: {
  e?: { error?: unknown }
  defaultTip: string
  showErrorMsg?: boolean
}) => {
  if (isUnmounting) {
    return
  }
  let msg = ''
  if (showErrorMsg) {
    const error = e?.error
    if (error && typeof error === 'object' && 'message' in error && error.message) {
      msg = String(error.message)
    } else if (typeof error === 'string') {
      msg = error
    }
  }
  // 仅合并同一地图实例中相同文案的提示；原始失败事件仍逐条透传给宿主。
  message.error({
    key: JSON.stringify([errorTipId, defaultTip, msg]),
    content: t(`webmap.${defaultTip}`) + msg
  })
}

const handleMapError = (event: { error?: unknown }) => {
  notifyErrorTip({ e: event, defaultTip: 'getLayerInfoFailed' })
}

const unbindMapError = () => {
  mapWithErrorListener?.off('error', handleMapError)
  mapWithErrorListener = undefined
}

// 瓦片等运行时资源失败只触发底层 error，初始化时订阅以覆盖首屏加载失败。
const bindMapError = (map: Map) => {
  if (isUnmounting || mapWithErrorListener === map) {
    return
  }
  // 初始化和加载完成可能传入同一实例；换图时只解绑本组件自己的监听。
  unbindMapError()
  mapWithErrorListener = map
  map.on('error', handleMapError)
}

const unregisterEvents = () => {
  if (viewModel && viewModelEventHandlers) {
    viewModel.un(viewModelEventHandlers)
    viewModelEventHandlers = undefined
  }
}

const cleanupWebMap = () => {
  if (isUnmounting) {
    return
  }
  isUnmounting = true
  unregisterEvents()
  unbindMapError()
  mapEvent.deleteMap(props.target)
  if (viewModel && viewModel.cleanWebMap) {
    viewModel.cleanWebMap()
  }
}

const destory = () => {
  if (props.autoresize) {
    removeListener(el.value, __resizeHandler)
  }
}

watch(
  () => props.mapId,
  () => {
    if (props.defaultLoading) {
      spinning.value = true
    }
  }
)
watch(
  () => props.loading,
  (newVal: boolean) => {
    spinning.value = newVal
  }
)
watch(
  () => props.layerStyle,
  next => {
    syncLayerStyleToViewModel(next)
  },
  { deep: true, immediate: true }
)

onMounted(() => {
  initializeWebMap()
  registerEvents()
})

onBeforeUnmount(() => {
  destory()
  cleanupWebMap()
})
</script>

<template>
  <div ref="el" :id="target" class="sm-component-web-map" :style="{ background: background, height: '100%', width:'100%', position: 'absolute' }">
    <slot></slot>
    <template v-for="(item, _index) in controlComponents" :key="`${item.name}_${_index}`">
      <component :is="componentMap[item.name]" v-bind="item.props"></component>
    </template>
    <sm-spin v-if="spinning" size="large" :spinning="spinning" :tip="t('webmap.loadingTip')" />
  </div>
</template>
