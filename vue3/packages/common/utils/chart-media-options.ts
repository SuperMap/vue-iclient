import { merge } from 'lodash-es'

type MediaSeries = { id?: string | number; data?: unknown; [key: string]: unknown }
type MediaRule = { option?: { series?: MediaSeries[]; [key: string]: unknown }; [key: string]: unknown }
type MediaOptions = { series?: MediaSeries[]; media?: MediaRule[]; [key: string]: unknown }

/** replaceMerge 会同时作用于 media：补入本轮真实系列，避免异步数据被无 series 的展示规则清空。 */
export function withMediaSeries<T extends MediaOptions>(options: T): T {
  if (!Array.isArray(options.media) || !Array.isArray(options.series)) {
    return options
  }
  const base = options.series
  return {
    ...options,
    media: options.media.map((rule) => {
      const patch = rule.option?.series
      let series = base
      if (Array.isArray(patch)) {
        // 显式声明全新系列 ID 是替换构图，不能把旧系列偷偷补回去。
        if (patch.some((item) => item.id !== undefined && !base.some((current) => current.id === item.id))) {
          return { ...rule, option: { ...rule.option, series: patch } }
        }
        const used = new Set<number>()
        series = patch.length ? base.map((item, index) => {
          const found = item.id !== undefined ? patch.findIndex((next) => next.id === item.id) : -1
          const target = found >= 0 ? found : patch[index]?.id === undefined ? index : -1
          const next = target >= 0 ? patch[target] : undefined
          if (!next) {
            return item
          }
          used.add(target)
          // 数据不参与深合并，避免每个展示断点复制大数组或拼接显式替换的数据。
          const { data: baseData, ...baseOptions } = item
          const { data: nextData, ...nextOptions } = next
          const resolved: MediaSeries = merge({}, baseOptions, nextOptions)
          resolved.data = Object.prototype.hasOwnProperty.call(next, 'data') ? nextData : baseData
          return resolved
        }) : []
        patch.forEach((item, index) => {
          if (!used.has(index)) {
            series.push(item)
          }
        })
      }
      return { ...rule, option: { ...rule.option, series } }
    })
  } as T
}
