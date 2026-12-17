import { computed, defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { getOption } = vi.hoisted(() => ({
  getOption: vi.fn(() => ({ dataZoom: [{ startValue: 2, endValue: 5 }] }))
}))

// jsdom 没有 Canvas，渲染交给桩组件；用例验证传入 ECharts 的配置与事件链路。
vi.mock('@supermapgis/common/hooks/index.common', () => ({
  useTheme: (props: Record<string, any>) => ({
    textColorStyle: computed(() => ({ color: props.textColor })),
    textColorHeadingStyle: computed(() => ({ color: props.textColor })),
    gisControlBgStyle: computed(() => ({ backgroundColor: props.background })),
    colorPrimary: computed(() => props.colorGroup?.[0]),
    colorGroup: computed(() => props.colorGroup)
  })
}))

vi.mock('vue-echarts', () => ({
  default: defineComponent({
    name: 'VChart',
    props: {
      option: { type: Object, default: () => ({}) }
    },
    setup(_, { expose }) {
      expose({ chart: { getOption } })
      return () => h('div', { class: 'sm-v-chart-stub' })
    }
  })
}))

import TimeRange from '../time-range.vue'

const dates = [
  '2020-04-25 01:00:00',
  '2020-04-25 02:00:00',
  '2020-04-25 03:00:00',
  '2020-04-25 04:00:00',
  '2020-04-25 05:00:00',
  '2020-04-25 06:00:00'
]

const getDataZoom = (wrapper: ReturnType<typeof mount>) =>
  (wrapper.findComponent({ name: 'VChart' }).props('option') as any).dataZoom[0]

describe('SmTimeRange', () => {
  afterEach(() => {
    getOption.mockClear()
  })

  it('renders the shared root and keeps the Vue2 dataZoom contract', () => {
    const wrapper = mount(TimeRange, {
      props: {
        data: dates,
        startValue: 0,
        endValue: 2,
        textColor: '#91A4C4',
        background: 'rgba(0, 0, 0, 0.2)'
      }
    })

    expect(wrapper.find('.sm-component-time-range').exists()).toBe(true)
    expect(wrapper.find('.sm-component-time-range').attributes('style')).toContain('rgba(0, 0, 0, 0.2)')
    const zoom = getDataZoom(wrapper)
    expect(zoom.type).toBe('slider')
    expect(zoom.show).toBe(true)
    expect(zoom.realtime).toBe(true)
    expect(zoom.startValue).toBe(0)
    expect(zoom.endValue).toBe(2)
    expect(zoom.backgroundColor).toBe('rgba(0, 0, 0, 0.2)')
    expect(zoom.textStyle.fontFamily).toBe('MicrosoftYaHei')
    expect(zoom.textStyle.fontSize).toBe(12)
    expect(zoom.handleStyle.color).toBe('#d9d9d9')
    wrapper.unmount()
  })

  it('formats axis labels with the MapDashboard formatter string', () => {
    const wrapper = mount(TimeRange, {
      props: { data: dates, formatter: 'MM-DD HH:mm:ss' }
    })

    const option = wrapper.findComponent({ name: 'VChart' }).props('option') as any
    expect(option.xAxis[0].data[0]).toBe('04-25\n01:00:00')
    expect(option.xAxis[0].data[5]).toBe('04-25\n06:00:00')
    wrapper.unmount()
  })

  it('keeps detail labels on hover without leaking lineHeight into ECharts 6 slider', () => {
    // ECharts 6 把 textStyle.lineHeight 计入 detail label 行距；面板默认 56 会把
    // “日期\n时间”两行撑出容器，hover 手柄时看不到起止时间。组件需剔除该值并显式
    // 声明 hover 显示手柄标签。
    const wrapper = mount(TimeRange, {
      props: {
        data: dates,
        textStyle: { color: '#fff', fontSize: 14, lineHeight: 56 }
      }
    })

    const zoom = getDataZoom(wrapper)
    expect(zoom.showDetail).toBe(true)
    expect(zoom.emphasis).toEqual({ handleLabel: { show: true } })
    expect(zoom.textStyle.color).toBe('#fff')
    expect(zoom.textStyle.fontSize).toBe(14)
    expect(zoom.textStyle.lineHeight).toBeUndefined()
    // 手柄标签在手外侧渲染，两端留边距避免贴边(尤其 end=末尾)时被画布裁切。
    expect(zoom.left).toBe(90)
    expect(zoom.right).toBe(90)
    wrapper.unmount()
  })

  it('keeps the default formatted range slider long', () => {
    const wrapper = mount(TimeRange, { props: { formatter: 'MM-DD HH:mm:ss', data: dates } })
    const zoom = getDataZoom(wrapper)
    expect(zoom.left).toBeLessThan(75)
    expect(zoom.right).toBeLessThan(75)
    wrapper.unmount()
  })
  it('reserves usable slider space when the container narrows', async () => {
    let resize: ResizeObserverCallback | undefined
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { resize = callback }
      observe() {}
      disconnect = disconnect
    })
    const wrapper = mount(TimeRange, { props: { data: dates, textStyle: { fontSize: 14 } } })
    try {
      resize?.([{ contentRect: { width: 150 } } as ResizeObserverEntry], {} as ResizeObserver)
      await wrapper.vm.$nextTick()
      const zoom = getDataZoom(wrapper)
      expect(150 - zoom.left - zoom.right).toBeGreaterThanOrEqual(24)
      expect(zoom.textStyle.fontSize).toBeLessThan(14)
      resize?.([{ contentRect: { width: 600 } } as ResizeObserverEntry], {} as ResizeObserver)
      await wrapper.vm.$nextTick()
      expect(getDataZoom(wrapper).textStyle.fontSize).toBe(14)
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
    expect(disconnect).toHaveBeenCalled()
  })
  it('keeps explicit colors and falls back to the theme after clearing them', async () => {
    const wrapper = mount(TimeRange, {
      props: {
        data: dates,
        textColor: '#91A4C4',
        colorGroup: ['#CB7C3F', '#fff'],
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderColor: '#fff',
        fillerColor: '#5A9B9C',
        textStyle: { color: '#fff', fontSize: 14, fontWeight: 'normal' },
        handleStyle: { color: '#000' }
      }
    })

    let zoom = getDataZoom(wrapper)
    expect(zoom.backgroundColor).toBe('rgba(255, 255, 255, 0.08)')
    expect(zoom.borderColor).toBe('#fff')
    expect(zoom.fillerColor).toBe('#5A9B9C')
    expect(zoom.textStyle).toMatchObject({ color: '#fff', fontSize: 14 })
    expect(zoom.handleStyle.color).toBe('#000')

    await wrapper.setProps({
      backgroundColor: '',
      borderColor: '',
      fillerColor: '',
      textStyle: { color: '' },
      handleStyle: {}
    })
    zoom = getDataZoom(wrapper)
    expect(zoom.borderColor).toMatch(/^rgba\(/)
    expect(zoom.fillerColor).toBe('#CB7C3F')
    expect(zoom.textStyle.color).toBe('#91A4C4')
    expect(zoom.handleStyle.color).toBe('#fff')
    wrapper.unmount()
  })

  it('emits datazoom with the values read back from the chart instance', () => {
    const wrapper = mount(TimeRange, { props: { data: dates } })
    wrapper.findComponent({ name: 'VChart' }).vm.$emit('datazoom', {})

    expect(wrapper.emitted('datazoom')?.[0]).toEqual([{ startValue: 2, endValue: 5 }])
    wrapper.unmount()
  })

  it('renders an empty range without throwing when data is cleared', async () => {
    const wrapper = mount(TimeRange, { props: { data: dates } })
    await wrapper.setProps({ data: [] })

    const option = wrapper.findComponent({ name: 'VChart' }).props('option') as any
    expect(option.dataZoom[0].startValue).toBe(0)
    expect(option.dataZoom[0].endValue).toBe(1)
    expect(option.xAxis[0].data).toEqual([])
    wrapper.unmount()
  })
})
