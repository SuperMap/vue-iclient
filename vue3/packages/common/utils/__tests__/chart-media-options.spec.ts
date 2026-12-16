import { describe, expect, it, vi } from 'vitest'
import { init } from 'echarts'
import { withMediaSeries } from '../chart-media-options'

describe('native media with asynchronous chart series', () => {
  it('keeps ordinary chart options untouched', () => {
    const options = { series: [{ type: 'line', data: [1, 2] }] }
    expect(withMediaSeries(options)).toBe(options)
  })
  it('materializes current data into media without changing the source or explicit empty series', () => {
    const data = [1, 2], base = { id: 'power', type: 'pie', data, radius: '80%' }
    const input = { series: [base], media: [{ option: { series: [{ id: 'power', top: 15 }] } },
      { option: { textStyle: { fontSize: 6 } } }, { option: { series: [] } }] }
    const result = withMediaSeries(input)
    expect(result.media[0].option.series[0]).toMatchObject({ id: 'power', top: 15, radius: '80%' })
    expect(result.media[0].option.series[0].data).toBe(data)
    expect(result.media[1].option.series).toBe(input.series)
    expect(result.media[2].option.series).toEqual([])
    expect(input.media[0].option.series?.[0]).toEqual({ id: 'power', top: 15 })
  })
  it('does not traverse data while merging presentation rules', () => {
    const data = [1]
    Object.defineProperty(data, '0', { get: () => { throw new Error('data must not be traversed') } })
    const result = withMediaSeries({ series: [{ type: 'pie', data }],
      media: [{ option: { series: [{ top: 12 }] } }] })
    expect(result.media[0].option.series[0].data).toBe(data)
  })
  it('respects explicit media data and a new series identity', () => {
    const base = { id: 'old', type: 'line', data: [1, 2, 3] }
    const updated = withMediaSeries({ series: [base], media: [{ option: { series: [{ id: 'old', data: [9] }] } }] })
    expect(updated.media[0].option.series[0].data).toEqual([9])
    const replacement = withMediaSeries({ series: [base], media: [{ option: { series: [{ id: 'new', type: 'bar', data: [5] }] } }] })
    expect(replacement.media[0].option.series).toEqual([{ id: 'new', type: 'bar', data: [5] }])
    expect(base.data).toEqual([1, 2, 3])
  })

  it('retains real line data when native replaceMerge runs after an asynchronous update and resize', () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: (text: string) => ({ width: text.length * 8 })
    } as any)
    const element = document.createElement('div')
    const chart = init(element, undefined, { renderer: 'svg', width: 240, height: 120 })
    try {
      const options = { xAxis: { type: 'category', data: ['A', 'B'] }, yAxis: { type: 'value' },
        series: [] as any[], media: [{ query: { maxWidth: 640 }, option: { textStyle: { fontSize: 8 } } }] }
      chart.setOption(withMediaSeries(options), { replaceMerge: ['series'] })
      chart.setOption(withMediaSeries({ ...options, series: [{ type: 'line', data: [500, 800] }] }),
        { replaceMerge: ['series'] })
      chart.resize({ width: 200, height: 100 })
      expect((chart.getOption().series as any[])[0].data).toEqual([500, 800])
    } finally {
      chart.dispose()
      context.mockRestore()
    }
  })
})
