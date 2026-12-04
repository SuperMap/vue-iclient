import { PRIORITY, type SeriesModel } from 'echarts'

export interface ChartHighlightOption {
  seriesIndex?: number[]
  dataIndex: number
  dimensionIndex?: number
  color?: string
}

export function usesHollowCircle(series?: { symbol?: string; __bxSymbolDisplay?: string }) {
  return series?.symbol === 'emptyCircle' || series?.__bxSymbolDisplay === 'emptyCircle'
}

interface SeriesNodeColors {
  points: Map<number, string>
  dimensions: Map<number, Record<number, string>>
}

interface ChartNodeDataItem {
  value?: unknown
  itemStyle?: object
  emphasis?: { itemStyle?: object }
}

interface ChartNodeSeries {
  type?: string
  symbol?: string
  data?: unknown[]
  __bxSymbolDisplay?: string
  __bxThresholdNodeOverlay?: boolean
  __bxThresholdNodeSourceIndex?: number
  __smHollowLineUsesStroke?: boolean
}

interface ThresholdNodeDataItem {
  value: [index: number, value: number, stroke: unknown, ...geometry: unknown[]]
}

export function withChartNodeHighlights<T extends { series?: ChartNodeSeries[] }>(
  options: T,
  highlights: ChartHighlightOption[],
  color?: string
): T {
  if (!options?.series?.length || !highlights?.length) {
    return options
  }
  const bySeries = new Map<number, SeriesNodeColors>()
  for (const { seriesIndex, dataIndex, dimensionIndex, color: customColor } of highlights) {
    const nodeColor = customColor || color
    if (!nodeColor) {
      continue
    }
    for (const index of seriesIndex ?? []) {
      const colors = bySeries.get(index) ?? { points: new Map(), dimensions: new Map() }
      bySeries.set(index, colors)
      if (dimensionIndex === undefined) {
        if (!colors.points.has(dataIndex)) {
          colors.points.set(dataIndex, nodeColor)
        }
      } else {
        const dimensions = colors.dimensions.get(dataIndex) ?? {}
        dimensions[dimensionIndex] ??= nodeColor
        colors.dimensions.set(dataIndex, dimensions)
      }
    }
  }

  return {
    ...options,
    series: options.series.map((series, seriesIndex) => {
      const colors = bySeries.get(series.__bxThresholdNodeSourceIndex ?? seriesIndex)
      if (!colors || !Array.isArray(series.data)) {
        return series
      }
      if (series.type === 'radar' && colors.dimensions.size) {
        // 每个雷达数据项是一组维度值，只把颜色交给对应的顶点，保留折线和整组系列样式。
        return {
          ...series,
          data: series.data.map((item: unknown, index) => {
            const dimensionColors = colors.dimensions.get(index)
            return dimensionColors
              ? { ...asDataItem(item), __smRadarDimensionColors: dimensionColors }
              : item
          })
        }
      }
      const hollowLine = series.type === 'line' && usesHollowCircle(series)
      if (colors.points.size && (hollowLine || series.__bxThresholdNodeOverlay)) {
        return {
          ...series,
          data: series.data.map((item: unknown, index) => {
            if (series.__bxThresholdNodeOverlay) {
              const overlayPoint = item as ThresholdNodeDataItem
              const [dataIndex, value, stroke, ...geometry] = overlayPoint.value
              const color = colors.points.get(dataIndex)
              return color && color !== stroke
                ? { ...overlayPoint, value: [dataIndex, value, color, ...geometry] }
                : item
            }
            const color = colors.points.get(index)
            if (!color || item == null) {
              return item
            }
            // 阈值使用原生空心符号，普通折线使用填背景色的圆。两者的描边由不同样式字段驱动。
            const key = series.__smHollowLineUsesStroke ? 'borderColor' : 'color'
            const node = asDataItem(item)
            return {
              ...node,
              itemStyle: { ...node.itemStyle, [key]: color },
              emphasis: {
                ...node.emphasis,
                itemStyle: { ...node.emphasis?.itemStyle, [key]: color }
              }
            }
          })
        }
      }
      return series
    })
  }
}

function asDataItem(item: unknown): ChartNodeDataItem {
  return item != null && typeof item === 'object' && !Array.isArray(item)
    ? (item as ChartNodeDataItem)
    : { value: item }
}

export const hollowLineColorExtension = {
  install(registers: { registerVisual: typeof import('echarts').registerVisual }) {
    registers.registerVisual(PRIORITY.VISUAL.GLOBAL - 1, {
      seriesType: 'line',
      performRawSeries: true,
      reset(series: SeriesModel) {
        // 在视觉样式计算前决定代表色。空心点用描边，实心点用填充，提示框读取同一颜色。
        const option = series.option as { __smHollowLineUsesStroke?: boolean }
        if (option.__smHollowLineUsesStroke === undefined) {
          return
        }
        series.visualDrawType = option.__smHollowLineUsesStroke ? 'stroke' : 'fill'
      }
    })
  }
}
