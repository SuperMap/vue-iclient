import { shallowRef, ref, computed, watch, onMounted, onBeforeUnmount, onUpdated, nextTick } from 'vue'
import { isEqual, debounce, cloneDeep, merge } from 'lodash-es'
import { addListener, removeListener } from 'resize-detector'
import type { ChartProps } from '@supermapgis/mapboxgl/components/chart/types'
import { useTimer } from '@supermapgis/common/hooks/useTimer'
import { useTheme } from '@supermapgis/common/hooks/useTheme'
import {
  getMultiColorGroup,
  chartThemeUtil,
  handleMultiGradient
} from '@supermapgis/common/utils/theme/chart'
import { fitChartAxisLayout } from '../utils/chart-axis-layout'
import { withMediaSeries } from '../utils/chart-media-options'
import { applyArabicDigitsToChartOptions } from '../utils/chart-arabic-number'
import { withRadarTooltipDimensions } from '@supermapgis/common/utils/chart-tooltip'
import { usesHollowCircle, withChartNodeHighlights, type ChartHighlightOption } from '../utils/chart-node-highlight'
import EchartsDataService from '@supermapgis/iclient-components-core/core/utils/EchartsDataService'
import {
  getFeatureCenter,
  setPopupArrowStyle,
  getColorWithOpacity,
  getDecimalsFormatterVal
} from '@supermapgis/iclient-components-core/core/utils/util'
import { ColorsPickerUtil } from '@supermapgis/iclient-common/util/ColorsPickerUtil';
import { message as Message } from 'ant-design-vue'
import * as ECharts from 'echarts'

// 枚举事件类型
const EVENTS = [
  'legendselectchanged',
  'legendselected',
  'legendunselected',
  'legendscroll',
  'datazoom',
  'datarangeselected',
  'timelinechanged',
  'timelineplaychanged',
  'restore',
  'dataviewchanged',
  'magictypechanged',
  'geoselectchanged',
  'geoselected',
  'geounselected',
  'pieselectchanged',
  'pieselected',
  'pieunselected',
  'mapselectchanged',
  'mapselected',
  'mapunselected',
  'axisareaselected',
  'focusnodeadjacency',
  'unfocusnodeadjacency',
  'brush',
  'brushselected',
  'rendered',
  'finished',
  'click',
  'dblclick',
  'mouseover',
  'mouseout',
  'mousemove',
  'mousedown',
  'mouseup',
  'globalout',
  'contextmenu'
]

export function useChart({ props, emit, viewModel, chartRef, mapNotLoadedTip }: { props: ChartProps, emit: any, viewModel: any, chartRef: any, mapNotLoadedTip: () => boolean }) {
  // 响应式数据
  // 容器尺寸只作为坐标轴预算的输入；每次都从原始 options 重算，不在上次结果上累加。
  const chartSize = ref({ width: 0, height: 0 })
  const chartTheme = ref({})
  const echartOptions = ref({})
  const explicitNodeHighlights = shallowRef<{ options: ChartHighlightOption[]; color?: string }>()
  const datasetChange = ref(false)
  const dataSeriesCache = ref({})
  const tablePopupProps = ref({} as any)
  const startSpin = ref(null)
  const customSeries = ref([])
  const dataZoomHandler = ref<(params: any) => any>()
  const pieAutoPlay = ref<any>(null)
  const startAngle = ref<any>(null)
  let __resizeHandler: (element: any) => void
  let __resizeQueued = false
  let echartsDataService = null

  function _queueChartResize() {
    if (__resizeQueued) return
    __resizeQueued = true
    nextTick(() => {
      __resizeQueued = false
      const doResize = () => resize({ silent: true })
      const raf = (globalThis as any).requestAnimationFrame
      if (typeof raf === 'function') {
        raf(doResize)
      } else {
        doResize()
      }
    })
  }

  useTimer(props, { timing })
  const { textColorStyle, containerBgStyle, colorGroup: colorGroupsData } = useTheme(props)

  const getGaugeColor = (index: number) => {
    const color = colorGroupsData.value[index]
    if (typeof color === 'string' && color !== '') {
      return color
    }
    const fallback = color?.colorStops?.[0]?.color
    return typeof fallback === 'string' && fallback !== '' ? fallback : index === 0 ? '#3fb1e3' : '#6be6c1'
  }

  const _optionsHandler = (options: any, dataOptions: any, dataZoomChanged: boolean = false) => {
    dataOptions = dataOptions && cloneDeep(dataOptions)
    options = options && cloneDeep(options)
    const extraSeries = []

    if (options && options.legend && !options.legend.type) {
      options.legend.type = 'scroll'
    }

    const yAxis = options.yAxis
    const xAxis = options.xAxis

    if (xAxis && dataOptions.xAxis) {
      handleAxis(options, dataOptions, xAxis, yAxis)
    }

    if (props.seriesType === 'gauge') {
      const configuredTitle = options.series?.[0]?.data?.[0]?.name
      const dataItem = dataOptions.series?.[0]?.data?.[0]
      if (dataItem && typeof dataItem === 'object') {
        dataItem.name = typeof configuredTitle === 'string' ? configuredTitle : ''
      }
    }

    if (options && options.series && dataOptions.series) {
      handleSeries(dataOptions, options, dataZoomChanged, extraSeries)
    }

    if (options && options.radar && dataOptions.radar) {
      options.radar.indicator = Object.assign({}, dataOptions.radar.indicator || {})
      _handleRadarAxisLabelFormatter(options)
    }

    const series = dataOptions.series
    const isRingShine = options.series && options.series[0] && options.series[0].outerGap >= 0

    if (series && series.length && series[0].type === 'pie') {
      setItemStyleColor(false, series)
    }

    if (isRingShine) {
      dataOptions.series = _createRingShineSeries(series, options.series)
    }

    // 高亮选项处理
    if ((options.highlightOptions && options.highlightOptions.length > 0) || (props.highlightOptions && props.highlightOptions.length > 0)) {
      const highlightOptions = options.highlightOptions && options.highlightOptions.length > 0 ? options.highlightOptions : props.highlightOptions
      if (isRingShine) {
        dataOptions.series = _createRingShineHighlight(series, highlightOptions)
      } else {
        setItemStyleColor(false, series, highlightOptions)
      }
    }

    const mergeOptions = merge(options, dataOptions)
    if (extraSeries.length > 0) {
      mergeOptions.series.push(...extraSeries)
    }

    return normalizeChartOptions(mergeOptions)
  }

  const _handlerColorGroup = (serielDataLength: number) => {
    if (typeof colorGroupsData.value[0] === 'object') {
      return handleMultiGradient(colorGroupsData.value, serielDataLength)
    } else {
      return ColorsPickerUtil.getGradientColors(colorGroupsData.value, serielDataLength, 'RANGE')
    }
  }

  const _controlLabel = (normalLabel: any, maxLabels: number) => {
    if (normalLabel && normalLabel.show && maxLabels) {
      const endNormalLabel = cloneDeep(normalLabel)
      let formatMode
      if (endNormalLabel.formatter && typeof endNormalLabel.formatter === 'string') {
        formatMode = endNormalLabel.formatter
      } else if (endNormalLabel.originFormatter) {
        formatMode = endNormalLabel.originFormatter
      }
      endNormalLabel.formatter = function (params: any) {
        const { dataIndex, dimensionIndex } = params
        let { value, name, percent } = params
        name = getDecimalsFormatterVal(name, normalLabel.xFieldDecimals)
        value = getDecimalsFormatterVal(value, normalLabel.decimals)
        percent = getDecimalsFormatterVal(percent, normalLabel.decimals)
        const FORMATTER_MAP: Record<string, string> = {
          '{b}: {c}': `${name}: ${value}`,
          '{b}': `${name}`,
          '{c}': `${value}`,
          '{d}%': `${percent}%`
        }
        let result = ''
        // 雷达图的每个顶点共享 dataIndex，展示数量应按维度索引限制。
        if ((dimensionIndex ?? dataIndex) < maxLabels) {
          result = typeof normalLabel.formatter === 'function'
            ? normalLabel.formatter(params)
            : FORMATTER_MAP[formatMode || '{c}']
        }
        return result
      }
      return endNormalLabel
    }
    return normalLabel
  }

  // 计算属性
  const INVALID_THRESHOLD_COLLECTION = [undefined, null, '']

  const getChartSeriesType = (options: any) => {
    return props.seriesType || options?.series?.[0]?.type
  }

  const getSeriesFallbackColor = (series: any[], seriesIndex: number) => {
    const palette = getMultiColorGroup(colorGroupsData.value, Math.max(series.length, 1))
    return palette?.[seriesIndex]
  }

  const getVisualMapFallbackColor = (series: any[], seriesIndex: number) => {
    const paletteColor = getSeriesFallbackColor(series, seriesIndex)
    return typeof paletteColor === 'object' ? paletteColor?.colorStops?.[0]?.color : paletteColor
  }

  const getSeriesLineRenderColor = (serie: any, seriesIndex: number) => {
    return (
      serie?.lineStyle?.color ||
      props.colorGroup?.[seriesIndex] ||
      serie?.itemStyle?.borderColor ||
      serie?.itemStyle?.color ||
      getSeriesFallbackColor([serie], 0)
    )
  }

  const getSeriesNumericValues = (seriesData: any[] = []) => {
    return seriesData
      .map((item: any) => {
        let value = item
        if (Array.isArray(item)) {
          value = item[item.length - 1]
        } else if (item && typeof item === 'object' && 'value' in item) {
          value = Array.isArray(item.value) ? item.value[item.value.length - 1] : item.value
        }
        const nextValue = Number(value)
        return Number.isFinite(nextValue) ? nextValue : null
      })
      .filter((item: number | null): item is number => item !== null)
  }

  const getThresholdDatas = (thresholdConfig: any[], serieIndex: number) => {
    const thresholdItem = thresholdConfig?.[serieIndex]
    if (!thresholdItem?.show) {
      return []
    }
    switch (thresholdItem.type) {
      case 'data':
        return thresholdItem.dataConfig || []
      case 'number':
        return thresholdItem.rankConfig || []
      default:
        return []
    }
  }

  const normalizeLineSeries = (series: any[] = []) => {
    return series.map((serie: any, seriesIndex: number) => {
      const isLineSerie = serie && (serie.type === 'line' || (!serie.type && props.seriesType === 'line'))
      if (!isLineSerie) {
        return serie
      }
      if (!usesHollowCircle(serie)) {
        return { ...serie, __smHollowLineUsesStroke: false }
      }
      const nextSerie = cloneDeep(serie)
      const hasThreshold = getThresholdDatas(props.thresholdConfig || [], seriesIndex).length > 0
      nextSerie.__bxSymbolDisplay = 'emptyCircle'
      nextSerie.__smHollowLineUsesStroke = !hasThreshold
      const backgroundColor = props.background || '#fff'
      const fillColor =
        typeof nextSerie?.itemStyle?.color === 'object'
          ? nextSerie.itemStyle.color?.colorStops?.[0]?.color
          : nextSerie?.itemStyle?.color
      const backgroundFill =
        typeof backgroundColor === 'object'
          ? (backgroundColor as any)?.colorStops?.[0]?.color
          : backgroundColor
      const fillMatchesBackground =
        typeof fillColor === 'string' &&
        typeof backgroundFill === 'string' &&
        fillColor.toLowerCase() === backgroundFill.toLowerCase()
      const normalNodeColor =
        nextSerie?.itemStyle?.borderColor ||
        nextSerie?.lineStyle?.color ||
        (fillColor && !fillMatchesBackground ? nextSerie?.itemStyle?.color : undefined) ||
        getSeriesFallbackColor(series, seriesIndex)
      nextSerie.itemStyle = nextSerie.itemStyle || {}
      nextSerie.emphasis = nextSerie.emphasis || {}
      nextSerie.emphasis.itemStyle = nextSerie.emphasis.itemStyle || {}

      if (hasThreshold) {
        nextSerie.symbol = 'emptyCircle'
        if (normalNodeColor) {
          nextSerie.itemStyle.color = normalNodeColor
        }
        nextSerie.itemStyle.borderColor = undefined
        nextSerie.emphasis.itemStyle.color = undefined
        nextSerie.emphasis.itemStyle.borderColor = undefined
        nextSerie.lineStyle = nextSerie.lineStyle || {}
        nextSerie.lineStyle.color = undefined
        nextSerie.emphasis.lineStyle = nextSerie.emphasis.lineStyle || {}
        nextSerie.emphasis.lineStyle.color = undefined
        return nextSerie
      }

      nextSerie.symbol = 'circle'
      if (nextSerie.itemStyle.borderWidth === undefined) {
        nextSerie.itemStyle.borderWidth = 2
      }
      if (normalNodeColor) {
        nextSerie.itemStyle.borderColor = normalNodeColor
        nextSerie.lineStyle = nextSerie.lineStyle || {}
        if (!nextSerie.lineStyle.color) {
          nextSerie.lineStyle.color = normalNodeColor
        }
      }
      nextSerie.itemStyle.color = backgroundColor
      nextSerie.emphasis.itemStyle.borderWidth = nextSerie.itemStyle.borderWidth
      nextSerie.emphasis.itemStyle.borderColor = nextSerie.itemStyle.borderColor
      nextSerie.emphasis.itemStyle.color = backgroundColor
      return nextSerie
    })
  }

  const buildThresholdVisualMap = (series: any[] = []) => {
    if (getChartSeriesType({ series }) !== 'line' || !props.thresholdConfig?.length) {
      return null
    }
    const visualMap = props.thresholdConfig.reduce((result: any[], item: any, index: number) => {
      const thresholdDatas = getThresholdDatas(props.thresholdConfig || [], index)
      if (!item?.show || !thresholdDatas.length) {
        return result
      }
      const values = getSeriesNumericValues(series[index]?.data)
      if (!values.length) {
        return result
      }
      const sortedValues = [...values].sort((prev, next) => next - prev)
      const outOfRangeColor = getVisualMapFallbackColor(series, index)
      const pieces = thresholdDatas.reduce((pieceResult: any[], piece: any) => {
        if (
          INVALID_THRESHOLD_COLLECTION.includes(piece?.min) &&
          INVALID_THRESHOLD_COLLECTION.includes(piece?.max)
        ) {
          return pieceResult
        }
        if (
          item.type === 'number' &&
          ((piece?.min && +piece.min > sortedValues.length) ||
            (piece?.max && +piece.max > sortedValues.length))
        ) {
          return pieceResult
        }
        const nextPiece = Object.assign({}, piece)
        if (!nextPiece.color && outOfRangeColor) {
          nextPiece.color = outOfRangeColor
        }
        if (INVALID_THRESHOLD_COLLECTION.includes(nextPiece.min)) {
          nextPiece.min = Math.min(...sortedValues)
        }
        if (INVALID_THRESHOLD_COLLECTION.includes(nextPiece.max)) {
          nextPiece.max = Math.max(...sortedValues)
        }
        if (item.type === 'number') {
          const start = nextPiece.min ? nextPiece.min - 1 : 0
          const end = nextPiece.max ? nextPiece.max : sortedValues.length
          const subValues = sortedValues.slice(start, end)
          if (!subValues.length) {
            return pieceResult
          }
          nextPiece.min = +subValues[subValues.length - 1]
          nextPiece.max = +subValues[0]
        }
        pieceResult.push(nextPiece)
        return pieceResult
      }, [])
      if (!pieces.length) {
        return result
      }
      result.push({
        show: false,
        seriesIndex: index,
        pieces,
        outOfRange: outOfRangeColor
          ? {
              color: outOfRangeColor
            }
          : undefined
      })
      return result
    }, [])
    return visualMap
  }

  const getDataValue = (item: any) => {
    if (Array.isArray(item)) {
      item = item[item.length - 1]
    } else if (item && typeof item === 'object' && 'value' in item) {
      item = Array.isArray(item.value) ? item.value[item.value.length - 1] : item.value
    }
    const nextValue = Number(item)
    return Number.isFinite(nextValue) ? nextValue : null
  }

  const matchThresholdPiece = (visualMapItem: any, value: number | null) => {
    if (value === null) {
      return null
    }
    const pieces = visualMapItem?.pieces || []
    for (let index = 0; index < pieces.length; index++) {
      const piece = pieces[index]
      let matched = true
      if (piece.value !== undefined) {
        matched = value === piece.value
      } else {
        if (piece.min !== undefined && value < piece.min) matched = false
        if (piece.max !== undefined && value > piece.max) matched = false
        if (piece.gt !== undefined && value <= piece.gt) matched = false
        if (piece.gte !== undefined && value < piece.gte) matched = false
        if (piece.lt !== undefined && value >= piece.lt) matched = false
        if (piece.lte !== undefined && value > piece.lte) matched = false
      }
      if (matched) {
        return piece
      }
    }
    return null
  }

  const getThresholdSegmentColor = (
    visualMapItem: any,
    startValue: number | null,
    endValue: number | null,
    fallbackColor: any
  ) => {
    const endMatch = matchThresholdPiece(visualMapItem, endValue)
    if (endMatch?.color) {
      return endMatch.color
    }
    const startMatch = matchThresholdPiece(visualMapItem, startValue)
    if (startMatch?.color) {
      return startMatch.color
    }
    return fallbackColor
  }

  const createThresholdLineOverlaySeries = (options: any, series: any[] = []) => {
    if (getChartSeriesType(options) !== 'line') {
      return []
    }
    const visualMapList = Array.isArray(options.visualMap)
      ? options.visualMap
      : options.visualMap
      ? [options.visualMap]
      : []

    return series.reduce((result: any[], serie: any, seriesIndex: number) => {
      const visualMapItem = visualMapList.find((item: any) => item.seriesIndex === seriesIndex)
      if (!visualMapItem?.pieces?.length || !Array.isArray(serie?.data) || serie.data.length < 2) {
        return result
      }

      const fallbackColor = getSeriesLineRenderColor(serie, seriesIndex)
      const lineWidth = serie?.lineStyle?.width ?? 2
      const lineOpacity = serie?.lineStyle?.opacity ?? 1
      const segmentData = []

      for (let index = 1; index < serie.data.length; index++) {
        const startValue = getDataValue(serie.data[index - 1])
        const endValue = getDataValue(serie.data[index])
        if (startValue === null || endValue === null) {
          continue
        }
        segmentData.push({
          value: [
            index - 1,
            startValue,
            index,
            endValue,
            getThresholdSegmentColor(visualMapItem, startValue, endValue, fallbackColor),
            lineWidth,
            lineOpacity
          ]
        })
      }

      if (!segmentData.length) {
        return result
      }

      serie.lineStyle = serie.lineStyle || {}
      serie.lineStyle.opacity = 0
      serie.emphasis = serie.emphasis || {}
      serie.emphasis.lineStyle = serie.emphasis.lineStyle || {}
      serie.emphasis.lineStyle.opacity = 0

      result.push({
        type: 'custom',
        coordinateSystem: 'cartesian2d',
        __bxThresholdLineOverlay: true,
        silent: true,
        animation: false,
        tooltip: {
          show: false
        },
        data: segmentData,
        renderItem: (params: any, api: any) => {
          const start = api.coord([api.value(0), api.value(1)])
          const end = api.coord([api.value(2), api.value(3)])
          return {
            type: 'line',
            shape: {
              x1: start[0],
              y1: start[1],
              x2: end[0],
              y2: end[1]
            },
            style: {
              stroke: api.value(4),
              lineWidth: api.value(5),
              opacity: api.value(6)
            },
            silent: true
          }
        }
      })
      return result
    }, [])
  }

  const createThresholdNodeOverlaySeries = (options: any, series: any[] = []) => {
    if (getChartSeriesType(options) !== 'line') {
      return []
    }
    const visualMapList = Array.isArray(options.visualMap)
      ? options.visualMap
      : options.visualMap
      ? [options.visualMap]
      : []

    return series.reduce((result: any[], serie: any, seriesIndex: number) => {
      const visualMapItem = visualMapList.find((item: any) => item.seriesIndex === seriesIndex)
      if (!usesHollowCircle(serie) || !visualMapItem?.pieces?.length || !Array.isArray(serie?.data) || !serie.data.length) {
        return result
      }

      const borderWidth = Number(serie?.itemStyle?.borderWidth ?? 2)
      if (!(borderWidth > 0)) {
        return result
      }
      const symbolSize = Array.isArray(serie?.symbolSize)
        ? Number(serie.symbolSize[0] ?? serie.symbolSize[serie.symbolSize.length - 1] ?? 8)
        : Number(serie?.symbolSize ?? 8)
      const radius = Math.max((Number.isFinite(symbolSize) ? symbolSize : 8) / 2, borderWidth / 2 + 1)
      const backgroundColor = props.background || '#fff'
      const fallbackBorderColor =
        visualMapItem?.outOfRange?.color || getSeriesLineRenderColor(serie, seriesIndex)
      const pointData = []

      for (let index = 0; index < serie.data.length; index++) {
        const value = getDataValue(serie.data[index])
        if (value === null) {
          continue
        }
        pointData.push({
          value: [
            index,
            value,
            matchThresholdPiece(visualMapItem, value)?.color || fallbackBorderColor,
            radius,
            borderWidth,
            backgroundColor
          ]
        })
      }

      if (!pointData.length) {
        return result
      }

      result.push({
        type: 'custom',
        coordinateSystem: 'cartesian2d',
        __bxThresholdNodeOverlay: true,
        __bxThresholdNodeSourceIndex: seriesIndex,
        silent: true,
        animation: false,
        z: (serie?.z ?? 2) + 2,
        zlevel: serie?.zlevel,
        tooltip: {
          show: false
        },
        data: pointData,
        renderItem: (params: any, api: any) => {
          const point = api.coord([api.value(0), api.value(1)])
          return {
            type: 'circle',
            shape: {
              cx: point[0],
              cy: point[1],
              r: api.value(3)
            },
            style: {
              stroke: api.value(2),
              fill: api.value(5),
              lineWidth: api.value(4)
            },
            silent: true
          }
        }
      })
      return result
    }, [])
  }

  const normalizeChartOptions = (options: any) => {
    if (!options?.series?.length) {
      return options
    }
    const nextOptions = cloneDeep(options)
    nextOptions.series = normalizeLineSeries(
      nextOptions.series.filter(
        (serie: any) => !serie?.__bxThresholdLineOverlay && !serie?.__bxThresholdNodeOverlay
      )
    )
    const visualMap = buildThresholdVisualMap(nextOptions.series)
    if (visualMap) {
      if (visualMap.length > 0) {
        nextOptions.visualMap = visualMap
      } else if (props.thresholdConfig?.length) {
        delete nextOptions.visualMap
      }
    }
    const thresholdLineOverlays = createThresholdLineOverlaySeries(nextOptions, nextOptions.series)
    if (thresholdLineOverlays.length > 0) {
      nextOptions.series.push(...thresholdLineOverlays)
    }
    const thresholdNodeOverlays = createThresholdNodeOverlaySeries(nextOptions, nextOptions.series)
    if (thresholdNodeOverlays.length > 0) {
      nextOptions.series.push(...thresholdNodeOverlays)
    }
    if (props.seriesType === 'gauge') {
      const thresholdConfig = props.thresholdConfig
      const selectedSeriesIndex = Number.isInteger(thresholdConfig?.seriesIndex)
        ? thresholdConfig.seriesIndex
        : 0
      const thresholdPalette = colorGroupsData.value
        .map((color: any) => typeof color === 'string' ? color : color?.colorStops?.[0]?.color)
        .filter((color: any): color is string => typeof color === 'string' && color !== '')
      const fallbackPalette = thresholdPalette.length ? thresholdPalette : ['#3fb1e3']
      nextOptions.series = nextOptions.series.map((series: any, seriesIndex: number) => {
        const nextSeries = { ...series }
        if (nextSeries.detail && typeof props.decimals === 'number') {
          nextSeries.detail = {
            ...nextSeries.detail,
            formatter: (value: number | string) => getDecimalsFormatterVal(value, props.decimals)
          }
        }

        if (
          seriesIndex !== selectedSeriesIndex ||
          ((props.gaugeVariant && props.gaugeVariant !== 'base') && thresholdConfig?.show !== true) ||
          nextSeries.axisLine?.show === false ||
          !Array.isArray(thresholdConfig?.pieces) ||
          !thresholdConfig.pieces.length
        ) {
          return nextSeries
        }

        const min = typeof nextSeries.min === 'number' ? nextSeries.min : 0
        const max = typeof nextSeries.max === 'number' ? nextSeries.max : 100
        if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
          return nextSeries
        }
        const pieces = thresholdConfig.pieces
          .filter((piece: any) => piece && typeof piece.color === 'string' && piece.color !== '')
          .map((piece: any) => ({
            min: Math.min(max, Math.max(min, typeof piece.min === 'number' ? piece.min : min)),
            max: Math.min(max, Math.max(min, typeof piece.max === 'number' ? piece.max : max)),
            color: piece.color as string
          }))
          .filter((piece: any) => piece.max >= piece.min)
          .sort((left: any, right: any) => left.min - right.min)
        if (!pieces.length) {
          return nextSeries
        }

        const stops: Array<[number, string]> = []
        let cursor = min
        let paletteIndex = 0
        const pushStop = (value: number, color: string) => {
          stops.push([Math.min(1, Math.max(0, (value - min) / (max - min))), color])
        }
        for (const piece of pieces) {
          if (piece.max < cursor) {
            continue
          }
          if (piece.min > cursor) {
            pushStop(piece.min, fallbackPalette[paletteIndex % fallbackPalette.length])
            paletteIndex += 1
          }
          pushStop(piece.max, piece.color)
          cursor = Math.max(cursor, piece.max)
        }
        if (cursor < max) {
          pushStop(max, fallbackPalette[paletteIndex % fallbackPalette.length])
        }
        nextSeries.axisLine = {
          ...nextSeries.axisLine,
          lineStyle: {
            ...nextSeries.axisLine?.lineStyle,
            color: stops
          }
        }
        return nextSeries
      })

      const getGaugeValue = (series: any) => {
        const item = series?.data?.[0]
        const value = Number(item && typeof item === 'object' ? item.value : item)
        return Number.isFinite(value) ? value : 0
      }

      if (props.gaugeVariant === 'mark' || props.gaugeVariant === 'shine') {
        const gaugeSeries = nextOptions.series[0]
        const scaleSeries = nextOptions.series[1]
        if (gaugeSeries && scaleSeries) {
          const min = typeof scaleSeries.min === 'number' ? scaleSeries.min : 0
          const max = typeof scaleSeries.max === 'number' ? scaleSeries.max : 100
          if (Number.isFinite(min) && Number.isFinite(max) && max > min) {
            const valueRatio = Math.min(1, Math.max(0, (getGaugeValue(gaugeSeries) - min) / (max - min)))
            const axisLine = gaugeSeries.axisLine || {}
            const lineStyle = axisLine.lineStyle || {}
            const stops = Array.isArray(lineStyle.color) ? [...lineStyle.color] : []
            const firstStop = Array.isArray(stops[0]) ? stops[0] : []
            const secondStop = Array.isArray(stops[1]) ? stops[1] : []
            stops[0] = [
              valueRatio,
              typeof firstStop[1] === 'string' && firstStop[1] !== '' ? firstStop[1] : getGaugeColor(0)
            ]
            stops[1] = [
              1,
              typeof secondStop[1] === 'string' && secondStop[1] !== '' ? secondStop[1] : getGaugeColor(1)
            ]
            nextOptions.series[0] = {
              ...gaugeSeries,
              min,
              max,
              axisLine: {
                ...axisLine,
                lineStyle: { ...lineStyle, color: stops }
              }
            }
          }

          nextOptions.series[1] = {
            ...scaleSeries,
            axisTick: {
              ...scaleSeries.axisTick,
              lineStyle: {
                ...scaleSeries.axisTick?.lineStyle,
                color: scaleSeries.axisTick?.lineStyle?.color || getGaugeColor(0)
              }
            },
            splitLine: {
              ...scaleSeries.splitLine,
              lineStyle: {
                ...scaleSeries.splitLine?.lineStyle,
                color: scaleSeries.splitLine?.lineStyle?.color || getGaugeColor(0)
              }
            },
            axisLabel: {
              ...scaleSeries.axisLabel,
              color: scaleSeries.axisLabel?.color || 'auto'
            }
          }
        }

        if (props.gaugeVariant === 'shine') {
          const setPieGradient = (seriesIndex: number, colors: string[]) => {
            const pieSeries = nextOptions.series[seriesIndex]
            const itemStyle = pieSeries?.itemStyle || {}
            const normal = itemStyle.normal || {}
            const color = normal.color || {}
            if (!Array.isArray(color.colorStops)) {
              return
            }
            nextOptions.series[seriesIndex] = {
              ...pieSeries,
              itemStyle: {
                ...itemStyle,
                normal: {
                  ...normal,
                  color: {
                    ...color,
                    colorStops: color.colorStops.map((stop: any, index: number) => ({
                      ...stop,
                      color: colors[index] || stop.color
                    }))
                  }
                }
              }
            }
          }
          const primaryColor = getGaugeColor(0)
          setPieGradient(2, [primaryColor, getGaugeColor(1)])
          setPieGradient(3, [
            getColorWithOpacity(primaryColor, 0.8),
            getColorWithOpacity(primaryColor, 0.5)
          ])
          setPieGradient(4, [
            getColorWithOpacity(primaryColor, 0.5),
            getColorWithOpacity(primaryColor, 0.3)
          ])
          setPieGradient(5, [
            getColorWithOpacity(primaryColor, 0.3),
            getColorWithOpacity(primaryColor, 0)
          ])
        }
      }

      if (props.gaugeVariant === 'spin') {
        const gaugeSeries = nextOptions.series[0]
        const pieSeries = nextOptions.series[1]
        if (gaugeSeries && pieSeries) {
          const radii = Array.isArray(pieSeries.radius) ? pieSeries.radius : []
          const radius = radii[0] || gaugeSeries.radius
          const radiusValue = Number.parseFloat(String(radius))
          const innerRadiusValue = Number.parseFloat(String(radii[1] || '0'))
          const value = getGaugeValue(gaugeSeries)
          const gaugeData = Array.isArray(gaugeSeries.data) ? [...gaugeSeries.data] : []
          const pieData = Array.isArray(pieSeries.data) ? [...pieSeries.data] : []
          const currentPieItem = (item: any, nextValue: number) => ({
            ...(item && typeof item === 'object' ? item : {}),
            value: nextValue
          })
          const currentPieSegment = (item: unknown, nextValue: number, index: number) => {
            const nextItem = currentPieItem(item, nextValue)
            const itemStyle = nextItem.itemStyle || {}
            const normal = itemStyle.normal || {}
            if (!itemStyle.color && !normal.color) {
              nextItem.itemStyle = {
                ...itemStyle,
                normal: { ...normal, color: getGaugeColor(index) }
              }
            }
            return nextItem
          }
          const customOptions = gaugeSeries.customOptions || {}
          const splitLine = gaugeSeries.splitLine || {}
          const splitLineStyle = splitLine.lineStyle || {}
          const nextGaugeSeries = {
            ...gaugeSeries,
            ...(radius ? { radius } : {}),
            data: gaugeData.map((item: any, index: number) => index === 0
              ? currentPieItem(item, value)
              : item),
            splitLine: {
              ...splitLine,
              length: Number.isFinite(radiusValue) && radiusValue > 0 && Number.isFinite(innerRadiusValue)
                ? `${Number(((radiusValue - innerRadiusValue) / radiusValue).toFixed(2)) * 100}%`
                : splitLine.length,
              lineStyle: {
                ...splitLineStyle,
                color: splitLineStyle.color || getColorWithOpacity(props.background || '#fff', 1)
              }
            },
            customOptions: {
              ...customOptions,
              color: customOptions.color || getGaugeColor(0)
            }
          }
          const nextPieData = pieData.length >= 2
            ? [
                currentPieSegment(pieData[0], value, 0),
                currentPieSegment(pieData[1], 100 - value > 0 ? 100 - value : 0, 1),
                ...pieData.slice(2)
              ]
            : pieData
          nextOptions.series[0] = nextGaugeSeries
          nextOptions.series[1] = { ...pieSeries, data: nextPieData }
        }
      }
    }
    return nextOptions
  }

  const _chartStyle = computed(() => ({
    width: '100%',
    height: props.headerName ? 'calc(100% - 30px)' : '100%'
  }))

  const parseOptions = computed(() => {
    if (!props.options?.series) {
      return props.options
    }
    if (props.options.series.find((item: any) => item.type === '2.5Bar')) {
      return {
        ...props.options,
        series: []
      }
    }
    if (props.options.series[0] && props.options.series[0].customType === 'customRingsSeries') {
      return normalizeChartOptions(props.options)
    }
    const series = props.options.series.map((serie: any) => {
      if (serie.label) {
        const cloneSerie = cloneDeep(serie)
        cloneSerie.label.normal = _controlLabel(cloneSerie.label.normal, cloneSerie.maxLabels)
        return cloneSerie
      }
      return serie
    })
    return normalizeChartOptions({
      ...props.options,
      series
    })
  })

  const _chartOptions = computed(() => {
    const currentOptions = (_isRequestData.value && echartOptions.value) || parseOptions.value
    const options = props.options?.series?.[0]?.customType === 'customRingsSeries'
      ? {
          ...currentOptions,
          series: [...(currentOptions?.series || []), ...customSeries.value]
        }
      : currentOptions
    const highlight = explicitNodeHighlights.value
    const nodeOptions = withChartNodeHighlights(
      options,
      highlight?.options ?? getConfiguredHighlights(),
      highlight?.color ?? props.highlightColor
    )
    return withMediaSeries(withRadarTooltipDimensions(applyArabicDigitsToChartOptions(fitChartAxisLayout(nodeOptions, chartSize.value))))
  })

  const chartUpdateOptions = ref<{ replaceMerge: string[]; notMerge?: boolean }>({
    replaceMerge: ['series', 'visualMap']
  })

  const getSeriesStructureSignature = (series: any[] = []) => {
    return JSON.stringify(
      series.map((serie: any) => ({
        id: serie?.id ?? null,
        name: serie?.name ?? null,
        type: serie?.type ?? null,
        customType: serie?.customType ?? null,
        coordinateSystem: serie?.coordinateSystem ?? null,
        xAxisIndex: serie?.xAxisIndex ?? null,
        yAxisIndex: serie?.yAxisIndex ?? null,
        datasetIndex: serie?.datasetIndex ?? null,
        thresholdOverlay: !!serie?.__bxThresholdLineOverlay
      }))
    )
  }

  const getDataZoomStructureSignature = (dataZoom: any) => {
    const list = Array.isArray(dataZoom) ? dataZoom : dataZoom ? [dataZoom] : []
    return JSON.stringify(
      list.map((item: any) => ({
        type: item?.type ?? null,
        mode: item?.mode ?? null,
        xAxisIndex: item?.xAxisIndex ?? null,
        yAxisIndex: item?.yAxisIndex ?? null
      }))
    )
  }

  // 是否传入dataset和datasetOptions
  const _isRequestData = computed(() => {
    return (
      props.dataset &&
      Object.keys(props.dataset).length > 0 &&
      (props.dataset.url || props.dataset.geoJSON) &&
      props.datasetOptions &&
      props.datasetOptions.length > 0
    )
  })

  const xBar = computed(() => {
    return props.options && props.options.yAxis && (props.options.yAxis.type === 'category' || props.options.yAxis[0]?.type === 'category')
  })

  const colorNumber = computed(() => {
    const length =
      (props.datasetOptions && props.datasetOptions.length) ||
      (echartOptions.value.series && echartOptions.value.series.length)
    let colorNum = colorGroupsData.value.length
    if (length && length > colorNum) {
      colorNum = length
    }
    return colorNum
  })

  // 监听器
  watch(
    () => props.theme,
    () => {
      chartTheme.value = null
    }
  )

  watch(
    () => colorGroupsData.value,
    (newVal, oldVal) => {
      if (!isEqual(newVal, oldVal)) {
        _setChartTheme()
        if (props.seriesType === 'gauge' && _isRequestData.value && dataSeriesCache.value) {
          echartOptions.value = _optionsHandler(props.options, dataSeriesCache.value)
        }
      }
    }
  )

  watch(
    () => textColorStyle.value,
    (newVal, oldVal) => {
      if (!isEqual(newVal, oldVal)) {
        _setChartTheme()
      }
    }
  )

  watch(
    () => containerBgStyle.value,
    (newVal, oldVal) => {
      if (!isEqual(newVal, oldVal)) {
        _setChartTheme()
      }
    }
  )

  watch(
    () => props.dataset,
    () => {
      if (_isRequestData.value) {
        _setEchartOptions(props.dataset, props.datasetOptions, props.options)
      }
      datasetChange.value = true
    },
    { deep: true }
  )

  watch(
    () => props.datasetOptions,
    (newVal, oldVal) => {
      if (!isEqual(newVal, oldVal)) {
        _setChartTheme()
        registerShape()
      }
      if (!echartsDataService && _isRequestData.value) {
        _setEchartOptions(props.dataset, props.datasetOptions, props.options)
      }
      if (echartsDataService) {
        echartsDataService.setDatasetOptions(props.datasetOptions)
      }
      if (echartsDataService && dataSeriesCache.value) {
        _changeChartData(echartsDataService, props.datasetOptions, props.options)
      }
    }
  )

  watch(
    () => props.options,
    () => {
      if (datasetChange.value && !dataSeriesCache.value) {
        return
      }
      if (dataSeriesCache.value && JSON.stringify(dataSeriesCache.value) !== '{}') {
        echartOptions.value = _optionsHandler(props.options, dataSeriesCache.value)
      } else {
        echartOptions.value = Object.assign({}, parseOptions.value)
      }
      _queueChartResize()
    },
    { deep: true }
  )

  watch(
    () => [props.thresholdConfig, props.decimals],
    () => {
      if (_isRequestData.value && dataSeriesCache.value) {
        echartOptions.value = _optionsHandler(props.options, dataSeriesCache.value)
      }
      _queueChartResize()
    },
    { deep: true }
  )

  watch(
    _chartOptions,
    (next, prev) => {
      const replaceMerge = ['visualMap']
      if (
        getSeriesStructureSignature(next?.series || []) !==
        getSeriesStructureSignature(prev?.series || [])
      ) {
        replaceMerge.unshift('series')
      }
      if (
        getDataZoomStructureSignature(next?.dataZoom) !==
        getDataZoomStructureSignature(prev?.dataZoom)
      ) {
        replaceMerge.unshift('dataZoom')
      }
      const previousColor = prev?.series?.[0]?.axisLine?.lineStyle?.color
      const nextColor = next?.series?.[0]?.axisLine?.lineStyle?.color
      const resetGaugeColor = props.seriesType === 'gauge' &&
        (!props.gaugeVariant || props.gaugeVariant === 'base') &&
        previousColor !== undefined && nextColor === undefined
      chartUpdateOptions.value = { replaceMerge, ...(resetGaugeColor ? { notMerge: true } : {}) }
    },
    { immediate: true }
  )

  watch(
    () => props.autoresize,
    () => {
      if (props.autoresize) {
        addListener(chartRef.value?.$el, __resizeHandler)
      } else {
        removeListener(chartRef.value?.$el, __resizeHandler)
      }
    }
  )

  watch(
    () => props.autoPlay,
    () => {
      _handlePieAutoPlay()
    }
  )

  watch(
    () => props.associatedMap,
    () => {
      if (!props.associatedMap) {
        clearPopup && clearPopup()
      }
    }
  )

  watch(
    () => props.highlightOptions,
    () => {
      setItemStyleColor()
    },
    { deep: true }
  )

  // 方法
  function _initAutoResize() {
    __resizeHandler = debounce(
      () => {
        resize()
      },
      100,
      { leading: true }
    )
    if (props.autoresize) {
      addListener(chartRef.value?.$el, __resizeHandler)
    }
  }

  function _initDataZoom() {
    dataZoomHandler.value = debounce(
      () => {
        _dataZoomChanged()
      },
      500,
      { leading: true }
    )
  }

  function getConfiguredHighlights(): ChartHighlightOption[] {
    const options = props.options?.highlightOptions
    return options?.length ? options : props.highlightOptions ?? []
  }

  function setItemStyleColor(
    isSet = true,
    series?: any[],
    highlightOptions?: ChartHighlightOption[],
    color?: string
  ) {
    const highlights = highlightOptions ?? getConfiguredHighlights()
    const highlightColor = color ?? props.highlightColor
    const targetSeries = series || cloneDeep(echartOptions.value?.series) || []
    targetSeries.forEach((serie: any, seriesIndex: number) => {
      const configured = props.options?.series?.[seriesIndex]
      if ((serie.type ?? props.seriesType) === 'line' && (usesHollowCircle(serie) || usesHollowCircle(configured))) {
        return
      }
      const colors = new Map<number, string | undefined>()
      for (const item of highlights) {
        if (item.dimensionIndex === undefined && item.seriesIndex?.includes(seriesIndex) && !colors.has(item.dataIndex)) {
          colors.set(item.dataIndex, item.color || highlightColor)
        }
      }
      serie.itemStyle = serie.itemStyle || { color: '' }
      // 高亮只覆盖命中的数据；普通色从原始配置读取，避免清除高亮后丢失自定义色或嵌套旧回调。
      const normalColor = configured?.itemStyle?.color
      serie.itemStyle.color = (params: any) => {
        const { dataIndex, color } = params
        if (colors.has(dataIndex)) {
          return colors.get(dataIndex)
        } else if (serie.type === 'pie') {
          const colorGroup = _handlerColorGroup(serie.data.length)
          return colorGroup[dataIndex]
        } else {
          return typeof normalColor === 'function' ? normalColor(params) : normalColor || color
        }
      }
    })
    if (isSet) {
      if (!series) {
        explicitNodeHighlights.value = highlightOptions ? { options: highlightOptions, color } : undefined
      }
      echartOptions.value = { ...echartOptions.value, series: targetSeries }
    }
  }

  const handleAxis = (options: any, dataOptions: any, xAxis: any, yAxis: any) => {
    let axis = xAxis
    const axisData = dataOptions.xAxis[0]
    let type = 'xAxis'
    if (Array.isArray(yAxis)){
      yAxis = yAxis[0];
    }
    if (yAxis && yAxis.type === 'category') {
      // 处理条形图
      type = 'yAxis'
      axis = yAxis
      dataOptions.yAxis = dataOptions.xAxis
      delete dataOptions.xAxis
      _initAxisLabel(
        yAxis.axisLabel,
        yAxis.decimals,
        dataOptions.yAxis[0].data,
        options.visualMap,
        dataOptions.series
      )
      delete options.yAxis.decimals
    }

    if (dataOptions.series.length === 0) {
      axis = [{}]
    } else if (!Array.isArray(axis)) {
      if (axisData.data && axisData.data.length) {
        axis.data = []
      }
      axis = [Object.assign({}, axisData, axis)]
    }

    options[type] = axis
  }

  const handleSeries = (
    dataOptions: any,
    options: any,
    dataZoomChanged: boolean,
    extraSeries: any[]
  ) => {
    if (dataOptions.series.length === 0) {
      options.series = []
    } else {
      options.series = options.series.map((element: any, index: number) => {
        return Object.assign({name:''},element, dataOptions.series[index] || {})
      })
      

      const parallelShowNumber = getParallelShowNumber(options.series)

      if (options.series[0].shape === 'cylinder') {
        setCylinderXAxis(parallelShowNumber, options)
      }

      configureSeries(options, dataOptions, parallelShowNumber, dataZoomChanged, extraSeries)

      // 玫瑰图多个选中
      if (options.series[0].type === 'pie' && options.series[0].roseType) {
        options.series = options.series.map((serie: any) => {
          if (!serie.roseType) {
            serie.roseType = options.series[0].roseType
          }
          return serie
        })
      }

      // pie的图例需要一个扇形是一个图例
      if (options.legend && options.series.length > 0 && options.series[0].type === 'pie') {
        options.legend.data = []
        options.series.forEach((element: any) => {
          if (element.data) {
            options.legend.data.push(...element.data.map((item: any) => item.name + ''))
          }
        })
      }
    }
  }

  const configureSeries = (
    options: any,
    dataOptions: any,
    parallelShowNumber: number,
    dataZoomChanged: boolean,
    extraSeries: any[]
  ) => {
    const dataZoom = options.dataZoom && options.dataZoom[0]
    const leftRightCount = parallelShowNumber / 2
    const baseSpace = 32
    let seriesSpace = 0
    let seriesSpaceCount = -Math.floor(leftRightCount)
    let seriesNameTag: string | null = null
    let colorIndex = 0

    options.series = options.series.map((serie: any, index: number) => {
      if (parallelShowNumber !== 0) {
        const serieName = serie.name.substring(serie.name.indexOf('-') + 1)
        if (!seriesNameTag) {
          seriesNameTag = serieName
          seriesSpace = getSericeSpace(parallelShowNumber, baseSpace, seriesSpaceCount)
        } else {
          if (seriesNameTag === serieName) {
            seriesSpace = getSericeSpace(parallelShowNumber, baseSpace, seriesSpaceCount)
          } else {
            seriesSpaceCount = -Math.floor(leftRightCount)
            seriesNameTag = serieName
            seriesSpace = getSericeSpace(parallelShowNumber, baseSpace, seriesSpaceCount)
            colorIndex += 1
          }
        }
        seriesSpaceCount += 1
      }

      const label = serie.label && serie.label.normal
      if (label && !label.smart) {
        serie.label.normal = _controlLabel(label, serie.maxLabels)
      }

      if (label && label.show && label.smart) {
        handleLabel(label, serie, options, dataZoom, dataZoomChanged)
      } else if (serie && serie.type !== 'pie' && serie.type !== 'radar') {
        const colorGroup = getMultiColorGroup(colorGroupsData.value, colorNumber.value)
        if (serie.type === '2.5Bar') {
          const shape = serie.shape
          const defaultColor = serie.itemStyle && serie.itemStyle.color
          if (['square', 'rectangle'].includes(shape)) {
            const cubeType = shape
            serie.type = 'custom'
            dataOptions.series[index] && (dataOptions.series[index].type = 'custom')
            serie.renderItem = _squareRectangleRenderItem(
              seriesSpace,
              defaultColor,
              colorGroup,
              cubeType,
              colorIndex
            )
          } else if (shape === 'cylinder') {
            handleCylinder(
              parallelShowNumber,
              dataOptions,
              index,
              serie,
              options,
              defaultColor,
              colorGroup,
              extraSeries
            )
          }
          delete serie.shape
        }
      }
      return serie
    })
  }

  const multipleYField = (optionSeries: any[]) => {
    const series = cloneDeep(optionSeries)
    const nameList = series.map(serie => {
      if (!serie.name.includes('-')) {
        return serie.name
      }
      const position = serie.name.indexOf('-')
      const prefix = serie.name.substring(0, position)
      if (isNaN(+prefix)) {
        return serie.name
      }
      return serie.name.substring(position + 1)
    })
    return series.length !== new Set(nameList).size
  }

  const getParallelShowNumber = (series: any[]) => {
    if (series.length === 0 || !multipleYField(series)) {
      // 0表示不进行并列显示
      return 0
    }
    let parallelShowNumber = 0
    const symbolPosition = series[0].name.indexOf('-')
    let firstSeriesName = series[0].name.substring(symbolPosition + 1)
    series.forEach(option => {
      const optionName = option.name.substring(symbolPosition + 1)
      if (firstSeriesName === optionName) {
        parallelShowNumber++
      }
    })
    return parallelShowNumber
  }

  const getSericeSpace = (
    parallelShowNumber: number,
    baseSpace: number,
    seriesSpaceCount: number
  ) => {
    if (parallelShowNumber === 0) return 0

    const leftRightCount = parallelShowNumber / 2
    const space = baseSpace * seriesSpaceCount

    if (seriesSpaceCount < 0) {
      return space - baseSpace * leftRightCount
    } else {
      return space + baseSpace * leftRightCount
    }
  }

  const handleLabel = (
    label: any,
    serie: any,
    options: any,
    dataZoom: any,
    dataZoomChanged: boolean
  ) => {
    label.position = label.position || 'top'
    let data = serie.data || []
    let startDataIndex = 0
    let endDataIndex = data.length > 0 ? data.length - 1 : 0
    if (dataZoom && dataZoom.show !== false) {
      if (dataZoom.start > dataZoom.end) {
        const oldStart = dataZoom.start
        dataZoom.start = dataZoom.end
        dataZoom.end = oldStart
      }
      if (dataZoomChanged) {
        const { startValue, endValue } = chartRef.value.chart.getOption().dataZoom[0] || {}
        startDataIndex = startValue
        endDataIndex = endValue
        options.dataZoom = options.dataZoom.map((val: any) => {
          if (startValue >= 0 && endValue >= 0) {
            val.startValue = startValue
            val.endValue = endValue
            delete val.start
            delete val.end
            return val
          }
          return val
        })
      } else {
        startDataIndex = Math.floor((dataZoom.start / 100) * data.length)
        endDataIndex = Math.ceil((dataZoom.end / 100) * data.length)
      }
      data = serie.data.slice(startDataIndex, endDataIndex + 1)
    }

    label.formatter = function ({ dataIndex, value }: any) {
      let result = ''
      if (
        dataIndex === startDataIndex ||
        dataIndex === endDataIndex ||
        Math.max.apply(null, data) + '' === value + ''
      ) {
        result = getDecimalsFormatterVal(value, label.decimals)
      }
      return result
    }
  }

  const _handleRadarAxisLabelFormatter = (options: any) => {
    if (typeof options.radar.decimals === 'number') {
      for (const key in options.radar.indicator) {
        const item = options.radar.indicator[key]
        item.text = getDecimalsFormatterVal(item.text, options.radar.decimals)
      }
      delete options.radar.decimals
    }
    return options
  }
  const _createRingShineDataOption = (data: any[], outerGap: number, isShine: boolean) => {
    if (!data) {
      return
    }
    const colors = _handlerColorGroup(data.length)
    const gapItem = {
      value: outerGap,
      name: '',
      itemStyle: {
        normal: {
          label: {
            show: false
          },
          labelLine: {
            show: false
          },
          color: 'rgba(0, 0, 0, 0)',
          borderColor: 'rgba(0, 0, 0, 0)',
          borderWidth: 0
        }
      }
    }
    let result = []
    for (let i = 0; i < data.length; i++) {
      let dataItem: any = {
        value: data[i].value,
        name: data[i].name
      }
      if (isShine) {
        dataItem.itemStyle = {
          borderWidth: 5,
          shadowBlur: 10,
          color: colors[i],
          borderColor: colors[i],
          shadowColor: colors[i]
        }
      }
      result.push(dataItem)
      if (data.length > 1) {
        result.push(gapItem)
      }
    }
    return result
  }

  const _createRingShineSeries = (series: any[], optionsSeries: any[]) => {
    if (optionsSeries) {
      props.datasetOptions.forEach((datasetOption: any, index: number) => {
        let { type, outerGap, isShine } = optionsSeries[index] || {}
        if (type === 'pie' && outerGap >= 0) {
          const data = series[index].data.map((val: any) => val.value)
          outerGap = outerGap || Math.min.apply(null, data) / 5
          series[index].data = _createRingShineDataOption(series[index].data, outerGap, isShine)
          delete optionsSeries[index].outerGap
          delete optionsSeries[index].isShine
        }
      })
    }
    return series
  }

  const _createRingShineHighlight = (
    series: any[],
    highlightOptions: any[],
    color = props.highlightColor
  ) => {
    series = series || []
    series = series.map((serie: any, seriesIndex: number) => {
      const dataIndexs = highlightOptions.map((item: any) => {
        if (item.seriesIndex && item.seriesIndex.includes(seriesIndex)) {
          return item.dataIndex
        }
      })
      const colors = highlightOptions.map((item: any) => {
        if (item.seriesIndex && item.seriesIndex.includes(seriesIndex)) {
          return item.color || color
        }
      })
      const serieDatas = (serie && serie.data) || []
      dataIndexs.forEach((dataIndex: number, index: number) => {
        serieDatas[dataIndex].itemStyle.color = colors[index]
        serieDatas[dataIndex].itemStyle.borderColor = colors[index]
        serieDatas[dataIndex].itemStyle.shadowColor = colors[index]
      })
      return serie
    })
    return series
  }

  const setCylinderXAxis = (parallelShowNumber: number, options: any) => {
    if (parallelShowNumber === 0) {
      return
    }
    const xAixsType = options.xAxis[0] && options.xAxis[0].type
    for (let i = 1; i <= parallelShowNumber; i++) {
      options.xAxis.push({
        type: xAixsType,
        show: false
      })
    }
  }

  const getOffsetDistance = (parallelShowNumber: number, index: number) => {
    if (parallelShowNumber === 0) {
      return '100%'
    }
    let distance
    if (parallelShowNumber % 2) {
      distance = -100 * Math.floor(parallelShowNumber / 2) + (index % parallelShowNumber) * 100
      return `${distance}%`
    } else {
      distance =
        -100 * (Math.floor(parallelShowNumber / 2) - 0.5) + (index % parallelShowNumber) * 100
    }
    return `${distance}%`
  }
  const handleExtraSeries = (
    parallelShowNumber: number,
    dataOptions: any,
    index: number,
    serie: any,
    extraSeries: any[],
    cirCleColor: any,
    cirCleColorFnList: any[]
  ) => {
    const baseColumnWidth = parallelShowNumber !== 0 ? `${100 / parallelShowNumber}%` : '100%'
    const nextSerieDatas = dataOptions.series[index + 1] && dataOptions.series[index + 1].data
    const offsetDistance = getOffsetDistance(parallelShowNumber, index)
    const xAxisIndex =
      parallelShowNumber !== 0 ? Math.ceil((index + 1) / parallelShowNumber) - 1 : 0
    serie.xAxisIndex = xAxisIndex
    extraSeries.push(
      // 头部的圆片
      {
        name: parallelShowNumber !== 0 ? serie.name : '',
        type: 'pictorialBar',
        symbolOffset: parallelShowNumber !== 0 ? [offsetDistance, '-50%'] : [0, -8],
        xAxisIndex: parallelShowNumber !== 0 ? xAxisIndex : 0,
        symbolPosition: 'end',
        z: 12,
        itemStyle: {
          normal: {
            color: cirCleColorFnList[0] || cirCleColor
          }
        },
        data: dataOptions.series[index].data.map((item: any, dataIndex: number) => {
          if (parallelShowNumber !== 0) {
            return {
              value: item,
              symbolSize: [baseColumnWidth, 15]
            }
          } else {
            return {
              value: item,
              symbolSize:
                !nextSerieDatas ||
                (nextSerieDatas[dataIndex] && +item >= +nextSerieDatas[dataIndex])
                  ? [baseColumnWidth, 15]
                  : [0, 15]
            }
          }
        })
      },
      {
        // 底部的圆片
        name: parallelShowNumber !== 0 ? serie.name : '',
        type: 'pictorialBar',
        xAxisIndex: parallelShowNumber !== 0 ? xAxisIndex : 0,
        symbolSize: parallelShowNumber !== 0 ? [baseColumnWidth, 10] : [offsetDistance, 10],
        symbolOffset: parallelShowNumber !== 0 ? [offsetDistance, '50%'] : [0, 5],
        z: 12,
        itemStyle: {
          normal: {
            color: cirCleColorFnList[1] || cirCleColor
          }
        },
        data: dataOptions.series[index].data
      }
    )
  }

  const setGradientColor = (color: any, nextColor: any) => {
    if (typeof color === 'string') {
      return new graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color },
        { offset: 1, color: nextColor || color }
      ])
    }
    return color
  }

  const handleCylinder = (
    parallelShowNumber: number,
    dataOptions: any,
    index: number,
    serie: any,
    options: any,
    defaultColor: any,
    colorGroup: any[],
    extraSeries: any[]
  ) => {
    serie.type = 'bar'
    serie.barGap = parallelShowNumber === 0 ? '-100%' : '0'
    if (parallelShowNumber !== 0) {
      const serieColor = defaultColor || colorGroup[Math.ceil((index + 1) / parallelShowNumber) - 1]
      if (serie.itemStyle) {
        serie.itemStyle.color = setGradientColor(serieColor, '#fff')
      } else {
        serie.itemStyle = {}
        serie.itemStyle.color = setGradientColor(serieColor, '#fff')
      }
    }
    options.tooltip && options.tooltip.trigger === 'axis' && (options.tooltip.trigger = 'item')
    dataOptions.series[index] && (dataOptions.series[index].type = 'bar')
    const colorIndex =
      parallelShowNumber !== 0 ? Math.ceil((index + 1) / parallelShowNumber) - 1 : index
    let cirCleColor = defaultColor || colorGroup[colorIndex]
    let cirCleColorFnList = []
    if (typeof cirCleColor === 'string') {
      cirCleColor = setGradientColor(cirCleColor, '#fff')
    }
    if (props.highlightOptions && props.highlightOptions.length > 0) {
      const matchDataList = []
      props.highlightOptions.forEach((item: any) => {
        if (item.seriesIndex.includes(index)) {
          let color = item.color || props.highlightColor
          if (typeof color === 'string') {
            color = setGradientColor(color, '#fff')
          }
          matchDataList.push({ dataIndex: item.dataIndex, color })
        }
      })
      if (matchDataList.length > 0) {
        cirCleColorFnList = ['topCirCleColorFn', 'bottomCirCleColorFn'].map(() => {
          return ({ dataIndex }: any) => {
            const matchData = matchDataList.find((item: any) => item.dataIndex === dataIndex)
            return matchData ? matchData.color : cirCleColor
          }
        })
      }
    }
    handleExtraSeries(
      parallelShowNumber,
      dataOptions,
      index,
      serie,
      extraSeries,
      cirCleColor,
      cirCleColorFnList
    )
  }

  const _squareRectangleRenderItem = (
    seriesSpace: number,
    defaultColor: any,
    colorGroup: any[],
    cubeType: string,
    colorIndex: number
  ) => {
    return (params: any, api: any) => {
      const location = api.coord([api.value(0), api.value(1)])
      let fillColor = defaultColor || colorGroup[colorIndex]
      if (props.highlightOptions && props.highlightOptions.length > 0) {
        const matchData = props.highlightOptions.find(
          (item: any) =>
            item.seriesIndex.includes(params.seriesIndex) && item.dataIndex === params.dataIndex
        )
        if (matchData && (matchData.color || props.highlightColor)) {
          fillColor = matchData.color || props.highlightColor
        }
      }
      let leftColor, rightColor, topColor
      if (typeof fillColor === 'object') {
        const copyLeftColor = cloneDeep(fillColor)
        const copyRightColor = cloneDeep(fillColor)
        const copyTopColor = cloneDeep(fillColor)
        copyLeftColor.colorStops[0].color = getColorWithOpacity(
          copyLeftColor.colorStops[0].color,
          0.4
        )
        copyLeftColor.colorStops[1].color = getColorWithOpacity(
          copyLeftColor.colorStops[1].color,
          0.4
        )
        copyRightColor.colorStops[0].color = getColorWithOpacity(
          copyRightColor.colorStops[0].color,
          0.7
        )
        copyRightColor.colorStops[1].color = getColorWithOpacity(
          copyRightColor.colorStops[1].color,
          0.7
        )
        copyTopColor.colorStops[0].color = getColorWithOpacity(
          copyTopColor.colorStops[0].color,
          0.85
        )
        copyTopColor.colorStops[1].color = getColorWithOpacity(
          copyTopColor.colorStops[1].color,
          0.85
        )
        leftColor = copyLeftColor
        rightColor = copyRightColor
        topColor = copyTopColor
      } else {
        leftColor = getColorWithOpacity(fillColor, 0.4)
        rightColor = getColorWithOpacity(fillColor, 0.7)
        topColor = getColorWithOpacity(fillColor, 0.85)
      }
      return {
        type: 'group',
        children: [
          {
            type: `Cube${cubeType}Left`,
            shape: {
              api,
              xValue: api.value(0),
              yValue: api.value(1),
              x: location[0] + seriesSpace,
              y: location[1],
              bottomYAxis: api.coord([api.value(0), 0])[1]
            },
            style: {
              fill: leftColor
            }
          },
          {
            type: `Cube${cubeType}Right`,
            shape: {
              api,
              xValue: api.value(0),
              yValue: api.value(1),
              x: location[0] + seriesSpace,
              y: location[1],
              bottomYAxis: api.coord([api.value(0), 0])[1]
            },
            style: {
              fill: rightColor
            }
          },
          {
            type: `Cube${cubeType}Top`,
            shape: {
              api,
              xValue: api.value(0),
              yValue: api.value(1),
              x: location[0] + seriesSpace,
              y: location[1],
              bottomYAxis: api.coord([api.value(0), 0])[1]
            },
            style: {
              fill: topColor
            }
          }
        ]
      }
    }
  }

  const getStringColor = (color: any) => {
    if (color instanceof Object) {
      return ((color.colorStops || [])[0] || {}).color
    }
    return color
  }

  const _initAxisLabel = (
    axisLabel: any,
    decimals: number,
    data: any[],
    visualMap: any,
    series: any
  ) => {
    if (!xBar.value) {
      return
    }
    const sortSeriesIndex = props.datasetOptions.findIndex(
      (item: any) => item.sort !== 'unsort' && item.rankLabel
    )
    if (sortSeriesIndex > -1 && axisLabel && data) {
      const orderNumLength = data.length.toString().length
      for (
        let index = 0, len = data.length, rankIndex = len - 1;
        index < len;
        index++, rankIndex--
      ) {
        const paddedNumber = rankIndex.toString().padStart(orderNumLength, '0')
        data[index] = `${paddedNumber}${data[index]}`
      }
      const firstVisualMap =
        visualMap && visualMap.find((item: any) => item.seriesIndex === sortSeriesIndex)
      axisLabel.rich = axisLabel.rich || {}
      axisLabel.rich.default = {
        backgroundColor: getStringColor(props.colorGroup[sortSeriesIndex]),
        width: 20,
        height: 20,
        align: 'center',
        borderRadius: 2
      }
      firstVisualMap &&
        firstVisualMap.pieces.forEach((item: any, index: number) => {
          axisLabel.rich[`color_${index}`] = {
            backgroundColor: item.color,
            width: 20,
            height: 20,
            align: 'center',
            borderRadius: 2
          }
        })
      const serieData = series && series[sortSeriesIndex].data
      axisLabel.formatter = function (label: string, index: number) {
        const orderNum = parseInt(label.slice(0, orderNumLength)) + 1
        const leftLabel = getDecimalsFormatterVal(label.slice(orderNumLength), decimals)
        const labelValue = serieData && +serieData[index]
        if (firstVisualMap) {
          const matchItemIndex = firstVisualMap.pieces.findIndex((item: any) => {
            let condition = true
            if (item.min) {
              condition = condition && labelValue >= item.min
            }
            if (item.max) {
              condition = condition && labelValue <= item.max
            }
            if (item.lte) {
              condition = condition && labelValue <= item.lte
            }
            if (item.gte) {
              condition = condition && labelValue >= item.gte
            }
            if (item.lt) {
              condition = condition && labelValue < item.lt
            }
            if (item.gt) {
              condition = condition && labelValue > item.gt
            }
            if (item.value) {
              condition = condition && labelValue === item.value
            }
            return condition
          })
          if (matchItemIndex > -1) {
            return [`{color_${matchItemIndex}|${orderNum}}  ${leftLabel}`].join('\n')
          }
        }
        return [`{default|${orderNum}}  ${leftLabel}`].join('\n')
      }
    }
  }

  function _handlePieAutoPlay() {
    const seriesType = _chartOptions.value?.series?.[0]?.type
    const echartsNode = chartRef.value?.chart
    if (_chartOptions.value?.legend?.data?.length && echartsNode && seriesType === 'pie') {
      clearPieAutoPlay(echartsNode)
      if (props.autoPlay) {
        setPieAutoPlay(echartsNode)
      }
    }
  }

  function setPieAutoPlay(echartsNode: any) {
    let i = -1
    pieAutoPlay.value = setInterval(() => {
      echartsNode.dispatchAction({
        type: 'downplay',
        seriesIndex: 0,
        dataIndex: i
      })
      i++
      if (i >= _chartOptions.value.legend.data.length) {
        i = 0
      }
      echartsNode.dispatchAction({
        type: 'highlight',
        seriesIndex: 0,
        dataIndex: i
      })
    }, 2000)
  }

  function clearPieAutoPlay(echartsNode: any) {
    clearInterval(pieAutoPlay.value)
    for (let i = 0; i < _chartOptions.value.legend.data.length; i++) {
      echartsNode.dispatchAction({
        type: 'downplay',
        seriesIndex: 0,
        dataIndex: i
      })
    }
  }

  function timing() {
    if (echartsDataService) {
      echartsDataService.getDataOption(props.dataset, xBar.value).then((options: any) => {
        hideLoading()
        // 缓存dataSeriesCache，请求后格式化成echart的数据
        dataSeriesCache.value = Object.assign({}, options)
        datasetChange.value = false
        // 设置echartOptions
        echartOptions.value = _optionsHandler(props.options, options)
        _queueChartResize()
      })
    }
  }

  // 请求数据,设置echartOptions
  function _setEchartOptions(dataset: any, datasetOptions: any, echartOptionsParam: any) {
    echartsDataService = null
    dataSeriesCache.value = null

    if (dataset.type !== 'geoJSON') {
      showLoading('default', {
        text: 'info.loading',
        color: colorGroupsData.value[0],
        textColor: textColorStyle.value.color,
        maskColor: 'rgba(0,0,0,0.8)',
        zlevel: 0
      })
    }

    const requestService = new EchartsDataService(dataset, datasetOptions)
    echartsDataService = requestService
    requestService.getDataOption(dataset, xBar.value).then((options: any) => {
      if (props.seriesType === 'gauge') {
        if (requestService !== echartsDataService) {
          return
        }
        if (!_isRequestData.value) {
          hideLoading()
          return
        }
      }
      hideLoading()
      dataSeriesCache.value = Object.assign({}, options)
      datasetChange.value = false
      echartOptions.value = _optionsHandler(props.seriesType === 'gauge' ? props.options : echartOptionsParam, options)
      _queueChartResize()
    })
  }

  function _changeChartData(echartsDataService: any, datasetOptions: any, echartOptionsParam: any) {
    const options = echartsDataService.formatChartData(datasetOptions, xBar.value)
    dataSeriesCache.value = Object.assign({}, options)
    echartOptions.value = _optionsHandler(echartOptionsParam, options)
    _queueChartResize()
  }

  function _setChartTheme() {
    if (!props.theme) {
      chartTheme.value = chartThemeUtil(
        containerBgStyle.value.backgroundColor,
        textColorStyle.value.color,
        colorGroupsData.value,
        colorNumber.value
      )
    }
  }

  function _getEchart() {
    return chartRef.value
  }

  // 以下全是同名调用echart的方法
  /**
   * 提供了一个更贴切的名称来描述 setOption 方法的实际行为。
   * @param {Object} options - 图表的配置项和数据
   * @param {Boolean} [notMerge = false] - 可选，是否不跟之前设置的 option 进行合并，默认为 false，即合并
   * @param {Boolean} [lazyUpdate = false] - 可选，阻止调用 setOption 时抛出事件，默认为 false，即抛出事件
   */
  const mergeOptions = (options: Record<string, any>, notMerge?: boolean, lazyUpdate?: boolean) => {
    _delegateMethod('setOption', options, notMerge, lazyUpdate)
    _queueChartResize()
  }

  /**
   * 此接口用于，在大数据量（百万以上）的渲染场景，分片加载数据和增量渲染。
   * @param {Object} params - 数据配置
   */
  const appendData = (params: Record<string, any>) => {
    _delegateMethod('appendData', params)
  }

  /**
   * 此接口用于，改变图表尺寸，在容器大小发生改变时需要手动调用。
   * @param {Object} [options] - options可缺省。有下面几个可选项：width, height, silent
   */
  const resize = (options?: { width?: number; height?: number; silent?: boolean }) => {
    // 每次从输入 options 重新计算，容器缩小再放大时不会累积历史留白与限宽。
    chartSize.value = {
      width: options?.width ?? chartRef.value?.$el?.clientWidth ?? 0,
      height: options?.height ?? chartRef.value?.$el?.clientHeight ?? 0
    }
    _delegateMethod('resize', options)
  }

  /**
   * 此接口用于，触发图表行为。
   * @param {Object} payload - 参数可以通过batch属性同时触发多个行为。
   */
  const dispatchAction = (payload: Record<string, any>) => {
    _delegateMethod('dispatchAction', payload)
  }

  /**
   * 此接口用于，转换坐标系上的点到像素坐标值。
   * @param {Object} finder - 用于指示『在哪个坐标系或者系列上判断』。
   * @param {Array|string} value - 要被转换的值。
   */
  const convertToPixel = (finder: Record<string, any>, value: number[] | string) => {
    _delegateMethod('convertToPixel', finder, value)
  }

  /**
   * 此接口用于，转换像素坐标值到逻辑坐标系上的点。是 convertToPixel 的逆运算。
   * @param {Object} finder - 用于指示『在哪个坐标系或者系列上判断』。
   * @param {Array|string} value - 要被转换的值。
   */
  const convertFromPixel = (finder: Record<string, any>, value: number[] | string) => {
    _delegateMethod('convertFromPixel', finder, value)
  }

  /**
   * 此接口用于，判断给定的点是否在指定的坐标系或者系列上。
   * @param {Object} finder - 用于指示『在哪个坐标系或者系列上判断』。
   * @param {Array} value - 要被判断的点。
   */
  const containPixel = (finder: Record<string, any>, value: number[]) => {
    return _delegateMethod('containPixel', finder, value)
  }

  /**
   * 此接口用于，显示加载动画效果。可以在加载数据前手动调用该接口显示加载动画，在数据加载完成后调用 hideLoading 隐藏加载动画。
   * @param {Object} [type] - 可选，加载动画类型，目前只有一种'default'。
   * @param {Object} [options] - 可选，加载动画配置项，跟type有关。
   */
  const showLoading = (type?: string, options?: Record<string, any>) => {
    _delegateMethod('showLoading', type, options)
  }

  /**
   * 此接口用于，隐藏动画加载效果。
   */
  const hideLoading = () => {
    _delegateMethod('hideLoading')
  }

  /**
   * 此接口用于，导出图表图片，返回一个 base64 的 URL，可以设置为Image的src。
   * @param {Object} options - 导出配置
   */
  const getDataURL = (options: Record<string, any>) => {
    return _delegateMethod('getDataURL', options)
  }

  /**
   * 此接口用于，导出联动的图表图片，返回一个 base64 的 url，可以设置为Image的src。导出图片中每个图表的相对位置跟容器的相对位置有关。
   * @param {Object} options - 导出配置
   */
  const getConnectedDataURL = (options: Record<string, any>) => {
    return _delegateMethod('getConnectedDataURL', options)
  }

  /**
   * 此接口用于，清空当前实例，会移除实例中所有的组件和图表。清空后调用 getOption 方法返回一个空对象（{}）。
   */
  const clear = () => {
    _delegateMethod('clear')
  }

  /**
   * 此接口用于，销毁实例，销毁后实例无法再被使用。
   */
  const dispose = () => {
    _delegateMethod('dispose')
  }

  // 内部调用的方法
  function _delegateMethod(methodName: string, ...args: any[]): any {
    if (chartRef.value && chartRef.value[methodName]) {
      return chartRef.value[methodName](...args)
    }
  }

  function unSupportedFeatureTip() {
    Message.destroy()
    Message.warning('chart.unSupportedData')
  }

  function handleChartClick(params: Record<string, any>) {
    if (props.associatedMap) {
      const { dataIndex } = params
      let features: Record<string, any>[] = []
      if (echartsDataService && echartsDataService.sortDataCache) {
        features = echartsDataService.sortDataCache.features || features
      }
      const selectedFeature = features[dataIndex]
      showDetailInfo(selectedFeature)
    }
  }

  function showDetailInfo(feature: Record<string, any>) {
    const coordinates = ((feature || {}).geometry || {}).coordinates
    const hasCoordinates = coordinates && !!coordinates.length
    if (hasCoordinates && viewModel.value) {
      const properties = feature.properties || {}
      const centerCoordinates = getFeatureCenter(feature)
      const propsData = generateTableData(properties)
      tablePopupProps.value = { ...propsData, visible: true }
      nextTick(() => {
        viewModel.value?.setPopupContent(centerCoordinates, tablePopupProps.value.$el, () =>
          setPopupArrowStyle(tablePopupProps.value.background)
        )
      })
    } else {
      const mapNotLoaded = mapNotLoadedTip()
      if (mapNotLoaded) {
        return
      }
      if (!hasCoordinates) {
        unSupportedFeatureTip()
      }
    }
  }

  function generateTableData(properties: Record<string, any>) {
    const propsData = {
      columns: [
        { title: 'search.attribute', dataIndex: 'attribute', width: 120 },
        { title: 'search.attributeValue', dataIndex: 'attributeValue', width: 150 }
      ],
      data: [] as Record<string, any>[]
    }
    for (let key in properties) {
      if (key && properties[key]) {
        const dataItem = {
          attribute: key,
          attributeValue: properties[key]
        }
        propsData.data.push(dataItem)
      }
    }
    return propsData
  }

  // function mapNotLoadedTip() {}

  function _dataZoomChanged() {
    let flag = false
    props.options?.series?.forEach((serie: any) => {
      const labelConfig = serie.label && serie.label.normal
      flag = labelConfig?.show && labelConfig?.smart
    })
    if (flag) {
      echartOptions.value = _optionsHandler(props.options, dataSeriesCache.value, true)
      _queueChartResize()
    }
  }

  function registerShape() {
    if (!props.datasetOptions || !props.options?.series) return

    props.datasetOptions.forEach((item: any, index: number) => {
      const graphicIntance = graphic
      if (!graphicIntance) return

      if (item.seriesType === '2.5Bar') {
        const cubeType = props.options.series[index].shape
        if (graphicIntance.getShapeClass(`Cube${cubeType}Left`)) {
          return
        }

        let CubeLeft: any, CubeRight: any, CubeTop: any
        switch (cubeType) {
          case 'square':
            // 绘制左侧面
            CubeLeft = graphicIntance.extendShape({
              shape: {
                x: 0,
                y: 0
              },
              buildPath: function (ctx: any, shape: any) {
                const bottomYAxis = shape.bottomYAxis
                const c0 = [shape.x, shape.y]
                const c1 = [shape.x - 13, shape.y - 13]
                const c2 = [shape.x - 13, bottomYAxis - 13]
                const c3 = [shape.x, bottomYAxis]
                ctx
                  .moveTo(c0[0], c0[1])
                  .lineTo(c1[0], c1[1])
                  .lineTo(c2[0], c2[1])
                  .lineTo(c3[0], c3[1])
                  .closePath()
              }
            })
            // 绘制右侧面
            CubeRight = graphicIntance.extendShape({
              shape: {
                x: 0,
                y: 0
              },
              buildPath: function (ctx: any, shape: any) {
                const bottomYAxis = shape.bottomYAxis
                const c1 = [shape.x, shape.y]
                const c2 = [shape.x, bottomYAxis]
                const c3 = [shape.x + 18, bottomYAxis - 9]
                const c4 = [shape.x + 18, shape.y - 9]
                ctx
                  .moveTo(c1[0], c1[1])
                  .lineTo(c2[0], c2[1])
                  .lineTo(c3[0], c3[1])
                  .lineTo(c4[0], c4[1])
                  .closePath()
              }
            })
            // 绘制顶面
            CubeTop = graphicIntance.extendShape({
              shape: {
                x: 0,
                y: 0
              },
              buildPath: function (ctx: any, shape: any) {
                const c1 = [shape.x, shape.y]
                const c2 = [shape.x + 18, shape.y - 9]
                const c3 = [shape.x + 5, shape.y - 22]
                const c4 = [shape.x - 13, shape.y - 13]
                ctx
                  .moveTo(c1[0], c1[1])
                  .lineTo(c2[0], c2[1])
                  .lineTo(c3[0], c3[1])
                  .lineTo(c4[0], c4[1])
                  .closePath()
              }
            })
            break
          case 'rectangle':
            // 绘制左侧面
            CubeLeft = graphicIntance.extendShape({
              shape: {
                x: 0,
                y: 0
              },
              buildPath: function (ctx: any, shape: any) {
                const bottomYAxis = shape.bottomYAxis
                const c0 = [shape.x, shape.y]
                const c1 = [shape.x - 13, shape.y - 13]
                const c2 = [shape.x - 13, bottomYAxis - 13]
                const c3 = [shape.x, bottomYAxis]
                ctx
                  .moveTo(c0[0], c0[1])
                  .lineTo(c1[0], c1[1])
                  .lineTo(c2[0], c2[1])
                  .lineTo(c3[0], c3[1])
                  .closePath()
              }
            })
            // 绘制右侧面
            CubeRight = graphicIntance.extendShape({
              shape: {
                x: 0,
                y: 0
              },
              buildPath: function (ctx: any, shape: any) {
                const bottomYAxis = shape.bottomYAxis
                const c1 = [shape.x, shape.y]
                const c2 = [shape.x, bottomYAxis]
                const c3 = [shape.x + 18, bottomYAxis - 9]
                const c4 = [shape.x + 18, shape.y - 9]
                ctx
                  .moveTo(c1[0], c1[1])
                  .lineTo(c2[0], c2[1])
                  .lineTo(c3[0], c3[1])
                  .lineTo(c4[0], c4[1])
                  .closePath()
              }
            })
            // 绘制顶面
            CubeTop = graphicIntance.extendShape({
              shape: {
                x: 0,
                y: 0
              },
              buildPath: function (ctx: any, shape: any) {
                const c1 = [shape.x, shape.y]
                const c2 = [shape.x + 18, shape.y - 9]
                const c3 = [shape.x + 5, shape.y - 22]
                const c4 = [shape.x - 13, shape.y - 13]
                ctx
                  .moveTo(c1[0], c1[1])
                  .lineTo(c2[0], c2[1])
                  .lineTo(c3[0], c3[1])
                  .lineTo(c4[0], c4[1])
                  .closePath()
              }
            })
            break
        }

        if (CubeLeft) graphicIntance.registerShape('Cube' + cubeType + 'Left', CubeLeft)
        if (CubeRight) graphicIntance.registerShape('Cube' + cubeType + 'Right', CubeRight)
        if (CubeTop) graphicIntance.registerShape('Cube' + cubeType + 'Top', CubeTop)
      }
    })
  }

  function getCirlPoint(x0: number, y0: number, r: number, angle: number) {
    let x1 = x0 + r * Math.cos((angle * Math.PI) / 180)
    let y1 = y0 + r * Math.sin((angle * Math.PI) / 180)
    return {
      x: x1,
      y: y1
    }
  }

  function spinLine(
    startAngle: number,
    endAngle: number,
    angle: number,
    effectColor: string,
    radius: number
  ) {
    return (params: any, api: any) => {
      return {
        type: 'arc',
        shape: {
          cx: api.getWidth() / 2,
          cy: api.getHeight() / 2,
          r: (Math.min(api.getWidth(), api.getHeight()) / 2) * radius,
          startAngle: ((startAngle + angle) * Math.PI) / 180,
          endAngle: ((endAngle + angle) * Math.PI) / 180
        },
        style: {
          stroke: effectColor,
          fill: 'transparent',
          lineWidth: 1.5
        },
        silent: true
      }
    }
  }

  function spinPoint(angle: number, spinAngle: number, effectColor: string, radius: number) {
    return (params: any, api: any) => {
      const x0 = api.getWidth() / 2
      const y0 = api.getHeight() / 2
      const r = (Math.min(api.getWidth(), api.getHeight()) / 2) * radius
      const point = getCirlPoint(x0, y0, r, angle + spinAngle)
      return {
        type: 'circle',
        shape: {
          cx: point.x,
          cy: point.y,
          r: 4
        },
        style: {
          stroke: effectColor,
          fill: effectColor
        },
        silent: true
      }
    }
  }

  function customRingsLine(
    startAngle: number,
    endAngle: number,
    angle: number,
    effectColor: string,
    effectRadius: number
  ) {
    let series = {
      name: 'ring0',
      type: 'custom',
      coordinateSystem: 'none',
      renderItem: null,
      data: [0]
    }
    series.renderItem = spinLine(startAngle, endAngle, angle, effectColor, effectRadius)
    return series
  }

  function customRingsPoint(
    startAngle: number,
    angle: number,
    effectColor: string,
    outEffectRadius: number
  ) {
    let series = {
      name: 'ring4',
      type: 'custom',
      coordinateSystem: 'none',
      renderItem: null,
      data: [0]
    }
    series.renderItem = spinPoint(startAngle, angle, effectColor, outEffectRadius)
    return series
  }

  function addEffect(angle: number) {
    angle = angle || 0
    const effectColor = props.options?.series?.[0]?.customOptions?.color || getGaugeColor(0)
    const effectRadius = props.options?.series?.[0]?.customOptions?.radius
    const outEffectRadius = effectRadius + 0.1
    // customRightBottomLine
    customSeries.value.push(customRingsLine(0, 90, angle, effectColor, effectRadius))
    // customRightTopLine
    customSeries.value.push(customRingsLine(270, 40, -angle, effectColor, outEffectRadius))
    // customLeftTopLine
    customSeries.value.push(customRingsLine(180, 270, angle, effectColor, effectRadius))
    // customLeftBottomLine
    customSeries.value.push(customRingsLine(90, 220, -angle, effectColor, outEffectRadius))
    if (props.options?.series?.[0]?.customOptions?.pointState === 'startPoint') {
      customSeries.value.push(customRingsPoint(270, -angle, effectColor, outEffectRadius))
      customSeries.value.push(customRingsPoint(90, -angle, effectColor, outEffectRadius))
    }
  }

  function startEffect() {
    let angle = 0
    startSpin.value = setInterval(() => {
      if (!props.options?.series) {
        return
      }
      if (props.options.series[0].customType === 'customRingsSeries') {
        customSeries.value = []
        angle += 3
        addEffect(angle)
      }
    }, 100)
  }

  function clearPopup() {
    if (viewModel.value) {
      viewModel.value.setPopupContent(null, null)
    }
  }

  // echarts所有静态方法
  /**
   * @function connect
   * 多个图表实例实现联动。
   * @param {string|Array} group - group的id，或者图表实例的数组。
   */
  function connect(group: string | any[]) {
    ECharts && ECharts.connect(group)
  }

  /**
   * 解除图表实例的联动，如果只需要移除单个实例，可以将通过将该图表实例 group 设为空。
   * @param {string} group - group的id。
   */
  function disconnect(group: string) {
    ECharts && ECharts.disconnect(group)
  }

  /**
   * 注册可用的地图，必须在包括 geo 组件或者 map 图表类型的时候才能使用。
   * @param {string} mapName - 地图名称，在 geo 组件或者 map 图表类型中设置的 map 对应的就是该值。
   * @param {Object} geoJSON - GeoJson 格式的数据，具体格式见 http://geojson.org/。
   * @param {Object} [specialAreas] - 可选。将地图中的部分区域缩放到合适的位置，可以使得整个地图的显示更加好看。
   */
  function registerMap(mapName: string, geoJSON: any, specialAreas?: any) {
    ECharts && ECharts.registerMap(mapName, geoJSON, specialAreas)
  }

  /**
   * 注册主题，用于初始化实例的时候指定。
   * @param {string} name - 主题命名。
   * @param {Object} theme - 主题配置。
   */
  function registerTheme(name: string, theme: any) {
    ECharts && ECharts.registerTheme(name, theme)
  }

  /**
   * @desc 图形相关帮助方法。
   */
  const graphic = ECharts?.graphic

  // 初始化
  _setChartTheme()
  registerShape()
  const smChart = shallowRef()
  
  onMounted(() => {
    smChart.value = _getEchart().chart
    // 派发echart所有事件
    EVENTS.forEach(event => {
      smChart.value?.on(event, (params: any) => {
        if (event === 'click') {
          handleChartClick(params)
        }
        if (event === 'finished') {
          emit('load', smChart.value?.getZr())
        }
        emit(event, params)
      })
    })

    _initAutoResize()
    _initDataZoom()

    if (props.options?.series?.[0]?.customType === 'customRingsSeries') {
      startEffect()
    }

    if (!_isRequestData.value && props.autoPlay) {
      _handlePieAutoPlay()
    }

    if (_isRequestData.value) {
      _setEchartOptions(props.dataset, props.datasetOptions, props.options)
    }
  })

  onUpdated(() => {
    _handlePieAutoPlay()
  })

  onBeforeUnmount(() => {
    clearInterval(pieAutoPlay.value)
    clearInterval(startAngle.value)
    if (props.autoresize) {
      removeListener(chartRef.value?.$el, __resizeHandler)
    }
  })

  function getChartFeatures(isStastic: boolean):GeoJSON.Feature[] {
    const service = echartsDataService;
    const staticData = service.statisticDataCache;
    return isStastic
      ? staticData?.map((item: any) => ({ properties: item }))
      : service.sortDataCache && service.sortDataCache.features;
  }

  return {
    // 响应式数据
    chartTheme,
    tablePopupProps,

    // 计算属性
    _chartStyle,
    _chartOptions,
    chartUpdateOptions,

    // 方法
    getChartFeatures,
    mergeOptions,
    appendData,
    resize,
    dispatchAction,
    convertToPixel,
    convertFromPixel,
    containPixel,
    showLoading,
    hideLoading,
    getDataURL,
    getConnectedDataURL,
    clear,
    dispose,
    setItemStyleColor,
    handleChartClick,
    dataZoomHandler,

    // ECharts静态方法
    connect,
    disconnect,
    registerMap,
    registerTheme,
    graphic,
    smChart
  }
}
